/** Tests of the dinosaurs of Thunderfoot Park and of the swingers on five other tracks. */
import { describe, expect, it } from 'vitest';
import { TRACKS } from '../../track';
import { KART, SIM_DT } from '../config';
import { createKart, type KartState } from '../kart';
import { Track } from '../track';
import { BITE_RADIUS, FOOT_RADIUS, Herd, Longneck, Rex } from './dinos';
import { Swinger } from './swinger';
import { HazardSystem } from './system';

const park = new Track(TRACKS.find((d) => d.name === 'Thunderfoot Park')!);
const list = new HazardSystem(park).list;
const straddler = list.find((h): h is Longneck => h instanceof Longneck && h.mode === 'straddle')!;
const walker = list.find((h): h is Longneck => h instanceof Longneck && h.mode === 'cross')!;
const rex = list.find((h): h is Rex => h instanceof Rex)!;
const herd = list.find((h): h is Herd => h instanceof Herd)!;
const half = park.def.width / 2;

/** A kart at a spot in the world, driving along the road at `speed`. */
function kartAt(track: Track, s: number, x: number, z: number, y: number, speed: number): KartState {
  const k = createKart(x, z, track.pointAt(s).heading, y);
  k.vel.x = Math.sin(k.heading) * speed;
  k.vel.z = Math.cos(k.heading) * speed;
  k.speed = speed;
  return k;
}
/** Sideways distance from the road centre of a point near the hazard. */
const lateral = (track: Track, s: number, x: number, z: number) => {
  const c = track.pointAt(s, 0);
  const r = track.pointAt(s, 1);
  return (x - c.x) * (r.x - c.x) + (z - c.z) * (r.z - c.z);
};

describe('dinosaurs', () => {
  it('are pure functions of the race clock', () => {
    for (const h of list) for (const t of [-4, 0, 3.7, 61.2]) {
      const first = JSON.stringify(h.pose(t));
      h.pose(t + 5);
      expect(JSON.stringify(h.pose(t))).toBe(first);
    }
  });

  it('the standing longneck always leaves the middle of the road open', () => {
    for (let t = 0; t < 20; t += 0.1) {
      for (const f of straddler.feet(t)) expect(Math.abs(lateral(park, straddler.s, f.x, f.z))).toBeGreaterThan(FOOT_RADIUS + 1.8);
      const c = park.pointAt(straddler.s);
      expect(straddler.affect(kartAt(park, straddler.s, c.x, c.z, c.y, 25), t, SIM_DT, KART)).toBeNull();
    }
  });

  it('a foot coming down flattens you, a planted foot bounces you, a raised foot lets you through', () => {
    const seen = { stomp: 0, bounce: 0, under: 0 };
    for (let t = 0; t < 9; t += 0.02) {
      for (const f of straddler.feet(t)) {
        // Just in front of the foot, driving into it.
        const h = park.pointAt(straddler.s).heading;
        const k = kartAt(park, straddler.s, f.x - Math.sin(h) * 1.5, f.z - Math.cos(h) * 1.5, f.y, 20);
        const hit = straddler.affect(k, t, SIM_DT, KART);
        if (hit === null) { expect(f.lift).toBeGreaterThan(1.6); seen.under++; }
        else if (k.spinTime > 0) { expect(f.falling).toBe(true); seen.stomp++; }
        else { expect(k.speed).toBeLessThan(5); seen.bounce++; }
      }
    }
    expect(Math.min(seen.stomp, seen.bounce, seen.under)).toBeGreaterThan(0);
  });

  it('the walking longneck plants its feet: they do not slide', () => {
    let last = walker.feet(0);
    for (let t = 0.02; t < 36; t += 0.02) {
      const now = walker.feet(t);
      // (while it turns round at the far ends, out among the trees, the feet do shuffle)
      if (Math.abs(walker.body(t).lat) < half + 4) now.forEach((f, i) => { if (f.lift === 0 && last[i].lift === 0) expect(Math.hypot(f.x - last[i].x, f.z - last[i].z)).toBeLessThan(0.05); });
      last = now;
    }
  });

  it('the rex roars for over a second before it bites, and only bites its own spot', () => {
    const c = park.pointAt(rex.s, rex.target);
    const other = park.pointAt(rex.s, -rex.target);
    let warned = 0;
    let bites = 0;
    let start = 0;
    while (rex.pose(start).phase !== 'idle') start += 0.02; // begin between two attacks
    for (let t = start; t < start + 13; t += 0.02) {
      if (rex.pose(t).phase === 'warn') warned += 0.02;
      const hit = rex.affect(kartAt(park, rex.s, c.x, c.z, c.y, 20), t, SIM_DT, KART);
      if (hit) { expect(warned).toBeGreaterThan(1.2); bites++; }
      if (rex.pose(t).phase === 'idle') warned = 0;
      expect(rex.affect(kartAt(park, rex.s, other.x, other.z, other.y, 20), t, SIM_DT, KART)).toBeNull();
    }
    expect(bites).toBeGreaterThan(0);
    // Room to pass on the far side.
    expect(half + Math.abs(rex.target) - BITE_RADIUS).toBeGreaterThan(4);
  });

  it('the herd is off the road for most of its cycle', () => {
    let busy = 0;
    let n = 0;
    for (let t = 0; t < 17; t += 0.05, n++) if (herd.runners(t).some((r) => !r.hidden && Math.abs(r.lat) < half)) busy++;
    expect(busy / n).toBeGreaterThan(0.1);
    expect(busy / n).toBeLessThan(0.55);
  });
});

describe('swingers', () => {
  const all = TRACKS.flatMap((def) => { const track = new Track(def); return new HazardSystem(track).list.filter((h): h is Swinger => h instanceof Swinger).map((h) => ({ name: `${def.name} ${h.skin} ${h.id}`, track, h })); });
  it('five tracks have them', () => expect(new Set(all.map((a) => a.track.def.name)).size).toBe(5));

  it.each(all)('$name: always a gap to pass, and a hit bounces without spinning you out', ({ track, h }) => {
    const w = track.def.width / 2;
    for (let t = 0; t < h.period; t += h.period / 60) {
      const p = h.pose(t);
      const lat = Number(p.lat);
      // The wider side of the road leaves at least two kart widths.
      expect(w + Math.abs(lat) - h.radius).toBeGreaterThan(4);
      const heading = track.pointAt(h.s).heading;
      const k = kartAt(track, h.s, Number(p.x) - Math.sin(heading) * 1.8, Number(p.z) - Math.cos(heading) * 1.8, track.pointAt(h.s, lat).y, 25);
      expect(h.affect(k, t, SIM_DT, KART), `t=${t.toFixed(1)}`).toBe('hit');
      expect(k.spinTime).toBe(0);
      expect(k.speed).toBeLessThan(12);
    }
  });
});
