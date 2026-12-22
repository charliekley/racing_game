/**
 * The simulation world: track, karts, collisions and race rules. The host
 * calls `tick(getInput)` exactly SIM_HZ times per second; it returns events
 * (lap done, wall hit, drift sparks, …) for the UI, audio and phone haptics.
 */
import type { ControlInput } from '../shared/protocol';
import { DEFAULT_LOADOUT, sanitizeLoadout, type Loadout } from '../shared/characters';
import { ITEMS, KART, SIM_DT, START, type KartConfig } from './config';
import { kartConfigFor } from './classes';
import { Bouncers, type BounceEvent } from './bouncers';
import { stepCannons, type CannonEvent } from './cannon';
import { collideKarts, collideWalls, type CollisionEvent } from './collision';
import { Colliders } from './colliders';
import type { Ground } from './ground';
import { applyBoost, cloneKart, createKart, stepKart, stepSize, type KartEvent, type KartState } from './kart';
import { HazardSystem } from './hazards/system';
import type { HazardEvent } from './hazards/types';
import { ItemSystem, type ItemEvent } from './items/items';
import { seededRng } from './items/odds';
import { effectiveConfig } from './items/shrink';
import type { BotMoodEvent } from './bots';
import { Race, type RaceEvent, type RaceOptions } from './race';
import { ComboTracker, SlipstreamSystem, applyComboBonus, type StyleEvent } from './style';
import type { Track } from './track';
import { planScenery } from '../track/sceneryPlan';

export interface SpawnPoint {
  x: number;
  z: number;
  heading: number;
}

export type WorldEvent =
  | RaceEvent
  | CollisionEvent
  | { kind: 'boostPad'; slot: number }
  | { kind: 'respawn'; slot: number }
  | ItemEvent
  | CannonEvent
  | BounceEvent
  | BotMoodEvent
  | HazardEvent
  | StyleEvent
  | (KartEvent & { slot: number });

/** Wall hits softer than this (m/s) aren't reported. */
const WALL_EVENT_MIN_IMPACT = 3;
/** The carrier starts this high above the drop point (m). */
export const CARRIER_HEIGHT = 7;
/** Knockout: how high (m) the carrier lifts a knocked-out kart, and how long (s) the lift takes. */
export const KNOCKOUT_LIFT_HEIGHT = 30;
export const KNOCKOUT_LIFT_SECONDS = 2.5;
/** Falling rule: respawn when this far (m) below the road surface at the kart's nearest track point... */
export const FALL_BELOW_ROAD = 5;
/** ...or below this absolute height (m), whatever the road does. */
export const FALL_FLOOR_Y = -40;

export class World {
  /** Karts by player slot index. */
  readonly karts = new Map<number, KartState>();
  /** State at the previous tick (for render interpolation). */
  readonly prevKarts = new Map<number, KartState>();
  race: Race | null = null;
  /** Item boxes, held items and item objects (null until a race starts). */
  items: ItemSystem | null = null;
  /** Solid scenery (trees, houses, grandstands…). Built from the scenery plan in startRace unless set before. */
  colliders: Colliders | null = null;
  /** Track hazards such as lava geysers (null when the track has none). Pure functions of the race clock. */
  hazards: HazardSystem | null = null;
  /** Mushroom caps (Mushroom Valley): solid platforms and trampolines; null when the track has none. */
  bouncers: Bouncers | null = null;
  /** Slipstream charges (null until a race starts). */
  slip: SlipstreamSystem | null = null;
  /** Remembers tricks / mini-turbos / slingshots for the style combo. */
  private readonly combo = new ComboTracker();
  /** What each slot picked (character + kart body). Missing = the default loadout. */
  readonly loadouts = new Map<number, Loadout>();
  /** Per-slot physics numbers made from the loadout (cached in kartConfigFor). */
  private readonly configs = new Map<number, KartConfig>();
  /** Where each respawning kart is being lowered to. */
  private respawnTargets = new Map<number, { x: number; y: number; z: number }>();
  /** Knockout: karts being carried away, with the height they were lifted from and the seconds since. */
  private lifts = new Map<number, { y0: number; t: number }>();

  constructor(
    readonly ground: Ground,
    readonly track: Track | null = null,
    /** Seed for the item roulette: same seed + same inputs = same race. */
    private readonly seed = 1234,
  ) {}

  /** Set (or change) a slot's loadout. The default loadout is exactly the plain KART config. */
  setLoadout(slot: number, loadout: Loadout | undefined): void {
    if (!loadout) {
      this.loadouts.delete(slot);
      this.configs.delete(slot);
      return;
    }
    const l = sanitizeLoadout(loadout);
    this.loadouts.set(slot, l);
    this.configs.set(slot, kartConfigFor(l));
  }

  /** The physics numbers of one kart (KART itself for slots without a loadout). */
  configOf(slot: number): KartConfig {
    return this.configs.get(slot) ?? KART;
  }

  /** The kart's numbers right now: its own config adjusted for a Storm shrink or a squash (the same object when neither applies). */
  private activeConfig(slot: number, k: KartState): KartConfig {
    return effectiveConfig(this.configOf(slot), k);
  }

  addKart(slot: number, spawn: SpawnPoint): void {
    const hit = this.ground.sample(spawn.x, spawn.z);
    const k = createKart(spawn.x, spawn.z, spawn.heading, hit?.height ?? 0);
    if (hit?.index !== undefined) k.trackIndex = hit.index;
    this.karts.set(slot, k);
    this.prevKarts.set(slot, cloneKart(k));
  }

  /**
   * Put every slot on the starting grid and begin the countdown.
   * `loadouts` (optional) says which character + kart body each slot drives; slots missing
   * from it get the default loadout, which behaves exactly like the original single kart.
   */
  startRace(slots: number[], laps: number, loadouts?: ReadonlyMap<number, Loadout>, options: RaceOptions = {}): void {
    if (!this.track) throw new Error('startRace needs a track');
    this.loadouts.clear();
    this.configs.clear();
    for (const slot of slots) this.setLoadout(slot, loadouts?.get(slot) ?? DEFAULT_LOADOUT);
    this.karts.clear();
    this.prevKarts.clear();
    this.respawnTargets.clear();
    this.lifts.clear();
    const spots = slots.map((_, i) => (options.timeTrial ? this.track!.trialSpot(i, slots.length) : this.track!.gridSpot(i)));
    slots.forEach((slot, i) => this.addKart(slot, spots[i]));
    this.race = new Race({ length: this.track.length, checkpoints: this.track.checkpoints }, laps, slots, options);
    this.hazards = this.track.def.hazards?.length ? new HazardSystem(this.track) : null;
    this.bouncers = this.track.def.caps?.length ? new Bouncers(this.track) : null;
    this.slip = options.timeTrial ? null : new SlipstreamSystem();
    this.items = new ItemSystem(this.track, seededRng(this.seed), slots);
    if (options.timeTrial) {
      this.items.boxes.length = 0;
      for (const st of this.items.states.values()) st.held = { id: 'dash', count: 3 };
    }
    this.items.configOf = (slot) => this.configOf(slot);
    // Solid scenery: same plan the renderer draws from, so what you see is what you hit.
    const plan = planScenery(this.track);
    this.colliders ??= new Colliders([...plan.colliders, ...plan.pierColliders]); // scenery + bridge piers
    this.items.setColliders(this.colliders);
  }

  tick(getInput: (slot: number) => ControlInput): WorldEvent[] {
    const events: WorldEvent[] = [];
    const inputs = new Map<number, ControlInput>();
    for (const slot of this.karts.keys()) inputs.set(slot, getInput(slot));
    const frozen = this.race?.phase === 'countdown';
    // Hazards may replace the ground under karts (a raised drawbridge); otherwise this is just `this.ground`.
    let ground = this.hazards ? this.hazards.wrapGround(this.ground) : this.ground;
    // Mushroom caps are ground too (and orange ones bounce karts: see sim/bouncers.ts).
    if (this.bouncers) ground = this.bouncers.wrapGround(ground);

    for (const [slot, kart] of this.karts) {
      this.prevKarts.set(slot, cloneKart(kart));
      if (frozen) continue; // everyone waits on the grid during the countdown
      if (this.lifts.has(slot)) {
        this.liftAway(slot, kart); // Knockout: out of the race, carried up and away
        continue;
      }
      if (kart.respawnTime > 0) {
        this.lowerByCarrier(slot, kart);
        continue;
      }
      stepSize(kart, SIM_DT); // Storm shrink / squash timers
      // Rocket: the item system drives the kart along the road (no steering, no walls, nothing can hurt it).
      if (this.items?.rocketActive(slot)) {
        if (this.race?.phase === 'racing') {
          this.items.driveRocket(slot, kart, ground, SIM_DT, events as ItemEvent[]);
          continue;
        }
        this.items.cancelRocket(slot, kart); // the race is over: back to a normal kart
      }
      const cfg = this.activeConfig(slot, kart);
      // During a cap bounce the controls fly the kart (see Bouncers.fly); the plain air steering must not turn it too.
      const given = inputs.get(slot)!;
      const drive = this.bouncers?.bouncing(slot) ? { ...given, steer: 0 } : given;
      for (const e of stepKart(kart, drive, ground, SIM_DT, cfg)) {
        events.push({ ...e, slot });
        if (e.kind === 'trickBoost') this.noteStyle(slot, 'trick', kart, events);
        if (e.kind === 'miniTurbo') this.noteStyle(slot, 'miniTurbo', kart, events);
      }
      if (kart.grounded && kart.surface === 'boost') {
        if (kart.boostTime < KART.boostPadTime * 0.5) events.push({ kind: 'boostPad', slot });
        applyBoost(kart, KART.boostPadTime);
      }
      if (this.track && !kart.flight) {
        const impact = collideWalls(kart, this.track, cfg);
        if (impact > WALL_EVENT_MIN_IMPACT) events.push({ kind: 'wall', slot, impact });
        // Solid scenery bounces karts like walls do (and reports the same event for haptics/audio).
        const bump = this.colliders?.collideKart(kart, cfg) ?? 0;
        if (bump > WALL_EVENT_MIN_IMPACT) events.push({ kind: 'wall', slot, impact: bump });
        if (this.needsRespawn(kart)) {
          this.startRespawn(slot, kart);
          events.push({ kind: 'respawn', slot });
        }
      }
    }
    // Orange caps: a kart touching one is thrown along its arc; karts in the air after a bounce are guided to the landing.
    if (this.bouncers && !frozen) events.push(...this.bouncers.step(this.karts, SIM_DT, (slot) => this.configOf(slot), inputs));
    // Hazards act after kart physics, on the race clock (identical for every viewer and bot).
    if (this.hazards && this.race && !frozen) events.push(...this.hazards.step(this.race.time, this.karts, (slot) => this.configOf(slot)));
    // Launch cannons: capture, fly and land karts; a landing credits the skipped checkpoints.
    if (this.track && !frozen) {
      for (const e of stepCannons(this.track, this.karts, SIM_DT)) {
        events.push(e);
        if (e.kind === 'cannonLand' && this.race) {
          events.push(...this.race.grantProgress(e.slot, this.track.cannons[e.cannon].landing.s));
        }
      }
    }
    if (!frozen && !this.race?.timeTrial) {
      // Karts being carried back or flying through a cannon don't bump into anything.
      // Rockets are not bumped either (they knock others aside: see ItemSystem.rocketCollisions), and a full-size
      // kart drives over a shrunk one instead of bouncing off it.
      const active = new Map([...this.karts].filter(([slot, k]) => k.respawnTime <= 0 && !k.flight && !this.items?.rocketActive(slot)));
      const shrunk = (k: KartState) => k.size < ITEMS.shrunkBelow;
      events.push(
        ...collideKarts(
          active,
          KART,
          (slot) => this.activeConfig(slot, this.karts.get(slot)!).mass,
          (a, b) => !((a.size >= ITEMS.fullSizeAbove && shrunk(b)) || (b.size >= ITEMS.fullSizeAbove && shrunk(a))),
        ),
      );
    }

    // Slipstream: karts in each other's wake charge a boost.
    if (this.slip && this.race?.phase === 'racing') {
      for (const e of this.slip.tick(this.karts, (slot) => {
        const r = this.race!.racers.get(slot);
        return !r?.finished && !r?.out;
      })) {
        events.push(e);
        if (e.kind === 'slipBoost') this.noteStyle(e.slot, 'slipstream', this.karts.get(e.slot)!, events);
      }
    }

    // Items run while the race is on.
    if (this.items && this.race?.phase === 'racing') {
      // (a knocked-out kart is done with items too, like a finished one)
      const finished = new Set([...this.race.racers.values()].filter((r) => r.finished || r.out).map((r) => r.slot));
      events.push(...this.items.tick(this.karts, inputs, this.race.standings(), finished, ground));
      this.items.bodyCollisions(this.karts, events as ItemEvent[]);
    }

    if (this.race && this.track) {
      const positions = new Map<number, number>();
      for (const [slot, kart] of this.karts) {
        // In a cannon the kart is nowhere near the road: report the mouth so rankings don't jump around.
        positions.set(slot, kart.flight ? this.track.cannons[kart.flight.cannon].mouth.s : this.track.project(kart.pos.x, kart.pos.z, kart.trackIndex).s);
      }
      for (const e of this.race.tick(SIM_DT, positions, inputs)) {
        if (e.kind === 'startBoost') applyBoost(this.karts.get(e.slot)!, KART.startBoostTime * (e.perfect ? START.perfectBoostFactor : 1));
        if (e.kind === 'stall') this.karts.get(e.slot)!.stallTime = KART.startStallTime;
        if (e.kind === 'knockout') this.startLift(e.slot);
        if (e.kind === 'offCourse') {
          // Cut across and skipped checkpoints: the carrier drone takes it back to its last checkpoint.
          const k = this.karts.get(e.slot)!;
          if (k.respawnTime <= 0 && !k.flight) {
            this.startRespawn(e.slot, k);
            events.push({ kind: 'respawn', slot: e.slot });
          }
          continue; // the UI only needs the respawn
        }
        events.push(e);
      }
    }
    return events;
  }

  /** Record a style move; a completed combo adds a bonus boost and a `combo` event. */
  private noteStyle(slot: number, move: 'trick' | 'miniTurbo' | 'slipstream', kart: KartState, events: WorldEvent[]): void {
    if (!this.combo.note(slot, move, this.race?.time ?? 0)) return;
    applyComboBonus(kart);
    events.push({ kind: 'combo', slot });
  }

  /**
   * Fell off the road (into water, a chasm, off a cliff or bridge) or off the
   * world, or wandered far off course for a while. "Fell" is relative to the
   * road: more than FALL_BELOW_ROAD below the road at the nearest track point,
   * so elevated roads and hills don't cause false respawns.
   */
  private needsRespawn(k: KartState): boolean {
    if (k.pos.y < FALL_FLOOR_Y) return true;
    const track = this.track!;
    const p = track.project(k.pos.x, k.pos.z, k.trackIndex);
    if (k.pos.y < p.y - FALL_BELOW_ROAD) return true;
    const outside = Math.abs(p.d) - (p.width / 2 + track.def.offroadWidth);
    k.offTrackTime = outside > KART.offTrackDistance ? k.offTrackTime + SIM_DT : 0;
    // Wedged outside the course: only ground time counts (a jump over the edge is fine), any return resets it.
    if (outside <= KART.outsideDistance) k.outsideTime = 0;
    else if (k.grounded) k.outsideTime += SIM_DT;
    return k.offTrackTime > KART.offTrackRespawnTime || k.outsideTime > KART.outsideRespawnTime;
  }

  /**
   * Respawn point: the start of the last checkpoint section the kart has
   * reached (so no progress is gained), a little way in, on the centerline.
   */
  private startRespawn(slot: number, k: KartState): void {
    const track = this.track!;
    let s: number;
    const racer = this.race?.racers.get(slot);
    if (racer && this.race!.phase !== 'countdown') {
      const cps = track.checkpoints;
      s = cps[(racer.next - 1 + cps.length) % cps.length] + 6;
    } else {
      s = track.project(k.pos.x, k.pos.z, k.trackIndex).s - 20;
    }
    // A checkpoint can be in the middle of a mandatory flight. Walking
    // backwards to the first solid sample there can strand the kart just
    // beyond the capture line. Give it a short run-up to re-enter instead.
    for (const c of track.cannons) {
      if (!c.mandatory) continue;
      const ahead = track.deltaS(c.mouth.s, s);
      if (ahead >= 0 && ahead < track.deltaS(c.mouth.s, c.landing.s)) {
        s = c.mouth.s - 9;
        k.cannonCooldown = 0;
        break;
      }
    }
    // Never drop anyone into the water.
    while (track.inGap(s)) s -= 4;
    const lateral = ((slot % 3) - 1) * 2.5; // don't stack karts that fall in together
    const p = track.pointAt(s, lateral);
    const ground = track.sample(p.x, p.z, p.index);
    const y = ground?.height ?? p.y;
    Object.assign(k, {
      pos: { x: p.x, y: y + CARRIER_HEIGHT, z: p.z },
      vel: { x: 0, y: 0, z: 0 },
      heading: p.heading,
      speed: 0,
      yawRate: 0,
      grounded: false,
      boostTime: 0,
      driftDir: 0,
      driftCharge: 0,
      driftTier: 0,
      hopping: false,
      trickable: false,
      trickDone: false,
      offTrackTime: 0,
      outsideTime: 0,
      trackIndex: p.index,
      respawnTime: KART.respawnTime,
    });
    this.respawnTargets.set(slot, { x: p.x, y, z: p.z });
  }

  /** Knockout: the carrier takes this kart away (it keeps its place in the sky until the race ends). */
  private startLift(slot: number): void {
    const k = this.karts.get(slot);
    if (!k) return;
    this.respawnTargets.delete(slot);
    k.flight = null; // (a kart knocked out inside a cannon just drops out of it)
    this.lifts.set(slot, { y0: k.pos.y, t: 0 });
  }

  /** Knockout: raise a knocked-out kart on the carrier (ease-out), still and untouchable. */
  private liftAway(slot: number, k: KartState): void {
    const l = this.lifts.get(slot)!;
    l.t = Math.min(KNOCKOUT_LIFT_SECONDS, l.t + SIM_DT);
    const u = l.t / KNOCKOUT_LIFT_SECONDS;
    k.respawnTime = KART.respawnTime; // "being carried": no collisions, no items, the drone is drawn
    k.speed = 0;
    k.vel.x = k.vel.y = k.vel.z = 0;
    k.grounded = false;
    k.driftDir = 0;
    k.pos.y = l.y0 + KNOCKOUT_LIFT_HEIGHT * (1 - (1 - u) * (1 - u));
  }

  /** Carrier phase: ease the kart down onto the track, then hand back control. */
  private lowerByCarrier(slot: number, k: KartState): void {
    const target = this.respawnTargets.get(slot);
    k.respawnTime = Math.max(0, k.respawnTime - SIM_DT);
    if (!target) return;
    const t = k.respawnTime / KART.respawnTime; // 1 -> 0
    k.pos.x = target.x;
    k.pos.z = target.z;
    k.pos.y = target.y + CARRIER_HEIGHT * t * t; // slows down as it nears the ground
    if (k.respawnTime === 0) {
      k.pos.y = target.y;
      k.grounded = true;
      k.surface = 'road';
      this.respawnTargets.delete(slot);
    }
  }
}
