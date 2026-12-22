/**
 * Between the simulation and the wire, both directions:
 *  - `captureSnapshot` (host): read the running World into a plain Snapshot;
 *  - `prepareWorld` + `applySample` (remote screen): write snapshots into a World that never ticks.
 *
 * Why a World on the remote side: the renderer, the HUD, the minimap and the sound engine all read a `World`. The
 * screen calls the same `startRace`, which builds the same grid, item boxes and hazards from the track data, and from
 * then on only copies positions and timers into it. So there is one renderer, not two.
 */
import type { ItemEntity } from '../sim/items/types';
import { ITEM_IDS } from '../sim/items/types';
import { KART } from '../sim/config';
import { cloneKart, type KartState } from '../sim/kart';
import type { World } from '../sim/world';
import { TIMERS, type SnapEntity, type SnapKart, type Snapshot } from '../shared/net/snapshot';
import type { Sample } from './playback';

/** What the host knows about the moment besides the World itself. */
export interface CaptureInfo {
  raceId: number;
  seq: number;
  tick: number;
  rate: number;
  intro: boolean;
  hold: boolean;
  connected: (slot: number) => boolean;
  /** Slipstream charge 0..1 of a kart. */
  slip: (slot: number) => number;
}

export function captureSnapshot(world: World, info: CaptureInfo): Snapshot | null {
  const race = world.race;
  const items = world.items;
  if (!race || !items) return null;
  const order = race.standings();
  const karts: SnapKart[] = [];
  for (const [slot, k] of world.karts) {
    const r = race.racers.get(slot);
    const st = items.states.get(slot);
    const held = st?.held ?? null;
    karts.push({
      slot,
      x: k.pos.x, y: k.pos.y, z: k.pos.z,
      heading: k.heading, speed: k.speed, yawRate: k.yawRate, steer: k.steer, trackIndex: k.trackIndex,
      surface: k.surface, grounded: k.grounded, hopping: k.hopping, trickDone: k.trickDone,
      driftDir: k.driftDir, driftTier: k.driftTier, driftCharge: Math.min(1, k.driftCharge / KART.driftTier2),
      connected: info.connected(slot),
      place: r?.place || order.indexOf(slot) + 1 || order.length,
      lap: Math.max(0, r?.lap ?? 0),
      finished: r?.finished ?? false,
      out: r?.out ?? false,
      finishTime: r?.finishTime ?? null,
      item: held ? ITEM_IDS.indexOf(held.id) : null,
      itemCount: held?.count ?? 0,
      itemPack: held?.pack === true,
      trailing: st?.trailing ?? false,
      rolling: (st?.roulette ?? 0) > 0,
      timers: {
        boost: k.boostTime, stall: k.stallTime, spin: k.spinTime, star: k.starTime,
        zap: k.zapTime, squash: k.squashTime, rocket: k.rocketTime, respawn: k.respawnTime,
      },
      size: k.size,
      slip: info.slip(slot),
      flight: k.flight ? { cannon: k.flight.cannon, phase: k.flight.phase, t: k.flight.t, duration: k.flight.duration } : null,
    });
  }
  return {
    raceId: info.raceId, seq: info.seq, tick: info.tick, rate: info.rate, intro: info.intro, hold: info.hold,
    raceTime: race.time,
    done: race.phase === 'done',
    karts,
    boxes: items.boxes.map((b) => b.active),
    entities: items.entityList.map((e) => ({
      uid: e.uid & 0xffff, kind: e.kind, owner: e.owner, trailing: e.trailing, x: e.x, y: e.y, z: e.z, heading: e.heading, pitch: e.pitch ?? 0, roll: e.roll ?? 0,
    })),
  };
}

// --- Remote side ---------------------------------------------------------------------------------------------

/** What `applySample` keeps per World: the places from the latest snapshot and the item objects to draw. */
interface ReadModel {
  order: number[];
  entities: ItemEntity[];
}
const models = new WeakMap<World, ReadModel>();

/**
 * Turn a freshly started World into a read model: the two things the simulation works out itself (the ranking and the
 * list of item objects) are answered from the snapshots instead.
 */
export function prepareWorld(world: World): void {
  const m: ReadModel = { order: [...world.karts.keys()], entities: [] };
  models.set(world, m);
  world.race!.standings = () => m.order;
  Object.defineProperty(world.items!, 'entityList', { get: () => m.entities });
}

const lerp = (a: number, b: number, u: number) => a + (b - a) * u;
/** Blend two angles the short way round. */
function lerpAngle(a: number, b: number, u: number): number {
  const d = Math.atan2(Math.sin(b - a), Math.cos(b - a));
  return a + d * u;
}
/** Longer than this (m) between two snapshots is a teleport, not a movement. */
const TELEPORT = 30;

/** A count-down timer: runs down between the two snapshots, but does not start before the later one is reached. */
function timer(a: number, b: number, u: number, past: number): number {
  if (u >= 1) return Math.max(0, b - past);
  return b > a + 0.03 ? a : lerp(a, b, u);
}

/** Write the blended moment into the World. */
export function applySample(world: World, s: Sample<Snapshot>): void {
  const { a, b, u } = s;
  const m = models.get(world);
  const race = world.race;
  const items = world.items;
  if (!m || !race || !items) return;
  const now = u >= 1 ? b : a;
  const span = Math.max(1, b.tick - a.tick) / 60; // seconds of simulation between the two
  const past = Math.max(0, u - 1) * span * (b.rate > 0 ? 1 : 0); // seconds of guessing beyond b

  race.time = b.tick > a.tick ? lerp(a.raceTime, b.raceTime, u) : b.raceTime;
  if (now.raceTime < 0) race.time = Math.min(race.time, -1e-6); // the countdown must not show GO before the host's GO
  race.phase = now.done ? 'done' : now.raceTime < 0 ? 'countdown' : 'racing';

  const before = new Map(a.karts.map((k) => [k.slot, k]));
  for (const kb of b.karts) {
    const k = world.karts.get(kb.slot);
    if (!k) continue; // not in the roster we were given
    world.prevKarts.set(kb.slot, cloneKart(k));
    const ka = before.get(kb.slot) ?? kb;
    const f = u >= 1 ? kb : ka; // the snapshot whose yes/no facts hold for this kart
    applyKart(world, k, ka, kb, f, u, span, past);

    const r = race.racers.get(kb.slot);
    if (r) {
      r.lap = f.lap;
      r.finished = f.finished;
      r.out = f.out;
      r.finishTime = f.finishTime;
      r.place = f.finished || f.out || now.done ? f.place : null;
    }
    const st = items.states.get(kb.slot);
    if (st) {
      st.held = f.item === null ? null : { id: ITEM_IDS[f.item], count: f.itemCount, ...(f.itemPack ? { pack: true } : {}) };
      st.roulette = f.rolling ? 1 : 0;
      st.trailing = f.trailing;
    }
  }
  m.order = [...now.karts].sort((p, q) => p.place - q.place).map((k) => k.slot).filter((slot) => world.karts.has(slot));

  items.boxes.forEach((box, i) => (box.active = now.boxes[i] ?? true));

  const later = new Map(b.entities.map((e) => [e.uid, e]));
  const earlier = new Map(a.entities.map((e) => [e.uid, e]));
  m.entities = now.entities.map((e) => {
    const from = earlier.get(e.uid);
    const to = later.get(e.uid);
    return from && to && from !== to ? blendEntity(from, to, u) : { ...e };
  });
}

function blendEntity(a: SnapEntity, b: SnapEntity, u: number): ItemEntity {
  if (Math.hypot(b.x - a.x, b.z - a.z) > TELEPORT) return { ...(u >= 1 ? b : a) };
  return { ...b, x: lerp(a.x, b.x, u), y: lerp(a.y, b.y, u), z: lerp(a.z, b.z, u), heading: lerpAngle(a.heading, b.heading, Math.min(1, u)) };
}

function applyKart(world: World, k: KartState, a: SnapKart, b: SnapKart, f: SnapKart, u: number, span: number, past: number): void {
  // Being picked up by the carrier drone (or any other jump in place) is a cut, not a slide across the map.
  const cut = (b.timers.respawn > 0 && a.timers.respawn === 0) || Math.hypot(b.x - a.x, b.z - a.z) > TELEPORT;
  const v = cut ? (u >= 1 ? 1 : 0) : u; // position blend; above 1 = straight on past b
  const w = Math.min(1, v); // everything that must not be guessed further
  k.pos.x = lerp(a.x, b.x, v);
  k.pos.y = lerp(a.y, b.y, v);
  k.pos.z = lerp(a.z, b.z, v);
  // Velocity is not sent: it is the difference between the two positions.
  const inv = cut || a === b ? 0 : 1 / span;
  k.vel.x = (b.x - a.x) * inv;
  k.vel.y = (b.y - a.y) * inv;
  k.vel.z = (b.z - a.z) * inv;
  k.heading = lerpAngle(a.heading, b.heading, v);
  k.speed = lerp(a.speed, b.speed, w);
  k.yawRate = lerp(a.yawRate, b.yawRate, w);
  k.steer = lerp(a.steer, b.steer, w);
  const samples = world.track?.samples.length ?? 0;
  k.trackIndex = f.trackIndex >= 0 && f.trackIndex < samples ? f.trackIndex : -1; // (it indexes an array: check it)
  k.surface = f.surface;
  k.grounded = f.grounded;
  k.hopping = f.hopping;
  k.trickDone = f.trickDone;
  k.driftDir = f.driftDir;
  k.driftTier = f.driftTier;
  k.driftCharge = f.driftCharge * KART.driftTier2;
  const t = {} as Record<(typeof TIMERS)[number], number>;
  for (const name of TIMERS) t[name] = timer(a.timers[name], b.timers[name], u, past);
  k.boostTime = t.boost;
  k.stallTime = t.stall;
  k.spinTime = t.spin;
  k.starTime = t.star;
  k.zapTime = t.zap;
  k.squashTime = t.squash;
  k.rocketTime = t.rocket;
  k.respawnTime = t.respawn;
  k.size = lerp(a.size, b.size, w);
  if (f.flight) {
    const same = a.flight && b.flight && a.flight.phase === b.flight.phase;
    k.flight = { fromX: 0, fromY: 0, fromZ: 0, ...f.flight, t: same ? lerp(a.flight!.t, b.flight!.t, u) : f.flight.t };
  } else k.flight = null;
}
