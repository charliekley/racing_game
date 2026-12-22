/** The whole path without a browser: a real race -> snapshots as bytes -> a second World that never ticks. */
import { describe, expect, it } from 'vitest';
import { decodeSnapshot, encodeSnapshot } from '../shared/net/snapshot';
import { PlayerSlots } from '../host/playerSlots';
import { BotPack } from '../sim/bots';
import { SIM_DT } from '../sim/config';
import { Track } from '../sim/track';
import { World, type WorldEvent } from '../sim/world';
import { TRACKS } from '../track';
import { captureSnapshot } from './capture';
import { packEvents, parseEvents, type RaceSetup } from './messages';
import { RemoteRace } from './remoteRace';

const SLOTS = [0, 1, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13];

function pair(trackIndex: number) {
  const track = new Track(TRACKS[trackIndex]);
  const host = new World(track, track);
  host.startRace(SLOTS, 2);
  const far = new World(track, track);
  far.startRace(SLOTS, 2);
  const setup: RaceSetup = {
    id: 9, track: track.def.name, laps: 2, knockout: false, mirror: false, timeTrial: false,
    racers: SLOTS.map((slot) => ({ slot, name: `R${slot}`, color: 0, bot: slot > 3, loadout: { character: 0, kart: 0 }, wins: 0 })),
  };
  const remote = new RemoteRace(setup, new PlayerSlots());
  remote.prepare(far);
  return { host, far, remote, bots: new BotPack('normal', () => false) };
}

describe('RemoteRace', () => {
  it('shows the same race a few hundredths of a second later', () => {
    const { host, far, remote, bots } = pair(0);
    const past: { tick: number; x: number; y: number; z: number }[] = [];
    const sentKinds: string[] = [];
    const gotKinds: string[] = [];
    let worst = 0;
    let bytes = 0;
    let snaps = 0;
    let orderDiffers = 0;
    const order: number[][] = [];
    for (let tick = 1; tick <= 60 * 60; tick++) {
      const events: WorldEvent[] = host.tick((slot) => bots.input(host, slot));
      const list = packEvents(events);
      sentKinds.push(...list.map((e) => e.kind));
      if (list.length) {
        const e = parseEvents(JSON.parse(JSON.stringify({ id: 9, tick, list })))!;
        remote.events(e.tick, e.list);
      }
      const k = host.karts.get(5)!;
      past[tick] = { tick, ...k.pos };
      order[tick] = host.race!.standings();
      if (tick % 2 === 0) {
        const buf = encodeSnapshot(captureSnapshot(host, { raceId: 9, seq: tick / 2, tick, rate: 1, intro: false, hold: false, connected: () => true, slip: () => 0 })!);
        bytes = Math.max(bytes, buf.byteLength);
        snaps++;
        remote.snapshot(decodeSnapshot(buf)!);
      }
      gotKinds.push(...remote.advance(far, SIM_DT).map((e) => e.kind));
      if (tick < 30) continue;
      // Compare with where the host's kart was at the tick now being shown.
      const play = remote.playback.now;
      const i = Math.floor(play);
      const h0 = past[i];
      const h1 = past[i + 1] ?? h0;
      const f = play - i;
      const shown = far.karts.get(5)!;
      if (shown.respawnTime > 0 || Math.hypot(h1.x - h0.x, h1.z - h0.z) > 2) continue; // (a cut: compared elsewhere)
      worst = Math.max(worst, Math.hypot(shown.pos.x - (h0.x + (h1.x - h0.x) * f), shown.pos.y - (h0.y + (h1.y - h0.y) * f), shown.pos.z - (h0.z + (h1.z - h0.z) * f)));
      if (far.race!.standings().join() !== order[i].join() && far.race!.standings().join() !== order[i - 1].join()) orderDiffers++;
    }
    expect(snaps).toBe(1800);
    expect(bytes).toBeLessThan(1100);
    expect(worst).toBeLessThan(0.25); // m
    expect(orderDiffers).toBe(0);
    expect(far.race!.phase).toBe('racing');
    expect(far.race!.time).toBeCloseTo(host.race!.time - (3600 - remote.playback.now) / 60, 1);
    expect(sentKinds.slice(0, gotKinds.length)).toEqual(gotKinds);
    expect(sentKinds.length - gotKinds.length).toBeLessThan(12); // (only the last moment is still on its way)
    expect(gotKinds).toContain('go');
  });

  it('can join in the middle, and pauses on the newest moment', () => {
    const { host, far, remote, bots } = pair(1);
    for (let t = 0; t < 1200; t++) host.tick((slot) => bots.input(host, slot));
    host.items!.states.get(4)!.held = { id: 'ricochet', count: 2, pack: true };
    const s = captureSnapshot(host, { raceId: 9, seq: 1, tick: 1200, rate: 1, intro: false, hold: false, connected: (x) => x !== 0, slip: () => 0 })!;
    remote.paused = true;
    remote.snapshot(decodeSnapshot(encodeSnapshot({ ...s, raceId: 8 }))!);
    expect(remote.ready).toBe(false); // another race's snapshot
    remote.snapshot(decodeSnapshot(encodeSnapshot(s))!);
    remote.advance(far, 0);
    for (const slot of SLOTS) {
      expect(far.karts.get(slot)!.pos.x).toBeCloseTo(host.karts.get(slot)!.pos.x, 1);
      expect(far.karts.get(slot)!.trackIndex).toBe(host.karts.get(slot)!.trackIndex);
    }
    expect(far.race!.standings()).toEqual(host.race!.standings());
    expect(far.items!.packOf(4)).toEqual({ id: 'ricochet', count: 2 });
    expect(far.items!.boxes.map((b) => b.active)).toEqual(host.items!.boxes.map((b) => b.active));
    expect(far.items!.entityList.length).toBe(host.items!.entityList.length);
  });

  it('ignores events about karts, hazards and cannons this race does not have', () => {
    const { host, far, remote } = pair(0);
    remote.snapshot(captureSnapshot(host, { raceId: 9, seq: 1, tick: 10, rate: 1, intro: false, hold: true, connected: () => true, slip: () => 0 })!);
    remote.events(1, [{ kind: 'boostPad', slot: 30 }, { kind: 'cannonFire', slot: 0, cannon: 200 }, { kind: 'hazardHit', slot: 0, hazard: 200, type: 'geyser' }, { kind: 'boostPad', slot: 0 }]);
    expect(remote.advance(far, 1 / 60)).toEqual([{ kind: 'boostPad', slot: 0 }]);
    expect(remote.hold).toBe(true);
  });
});
