import { describe, expect, it } from 'vitest';
import { decodeSnapshot, encodeSnapshot, isNewer, type SnapKart, type Snapshot } from './snapshot';

const kart = (slot: number, over: Partial<SnapKart> = {}): SnapKart => ({
  slot, x: 12.345, y: -3.2, z: -812.75, heading: 1.2, speed: 27.31, yawRate: -1.25, steer: -0.5, trackIndex: 1234, surface: 'offroad',
  grounded: true, hopping: false, trickDone: false, driftDir: -1, driftTier: 2, driftCharge: 0.6, connected: true, place: 1, lap: 2, finished: false, out: false,
  finishTime: null, item: null, itemCount: 0, itemPack: false, trailing: false, rolling: false,
  timers: { boost: 0, stall: 0, spin: 0, star: 0, zap: 0, squash: 0, rocket: 0, respawn: 0 }, size: 1, slip: 0, flight: null, ...over,
});
const snap = (over: Partial<Snapshot> = {}): Snapshot => ({
  raceId: 4242, seq: 77, tick: 5000, raceTime: -1.25, rate: 0.3, intro: true, hold: false, done: true,
  karts: [
    kart(0),
    kart(5, {
      place: 2, driftDir: 1, driftTier: 0, surface: 'boost', grounded: false, hopping: true, trickDone: true, connected: false, finished: true, out: true, finishTime: 123.456, trackIndex: -1,
      item: 10, itemCount: 3, itemPack: true, trailing: true, rolling: true, size: 0.45, slip: 0.5,
      timers: { boost: 1.5, stall: 0.1, spin: 0.9, star: 7.25, zap: 1.1, squash: 0.4, rocket: 6.5, respawn: 1 },
      flight: { cannon: 1, phase: 'air', t: 0.75, duration: 2.5 },
    }),
  ],
  boxes: [true, false, true, true, false, false, true, true, false, true],
  entities: [{ uid: 9, kind: 'hunter', owner: 5, trailing: true, x: 1, y: 2, z: 3, heading: -2, pitch: 0.2, roll: -0.1 }],
  ...over,
});

/** Same structure, numbers equal within the quantisation. */
function expectClose(a: unknown, b: unknown, path = ''): void {
  if (typeof a === 'number' && typeof b === 'number') expect(Math.abs(a - b), `${path}: ${a} vs ${b}`).toBeLessThan(0.03);
  else if (typeof a === 'object' && a !== null && b) {
    expect(Object.keys(a).sort(), path).toEqual(Object.keys(b as object).sort());
    for (const k of Object.keys(a)) expectClose((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k], `${path}.${k}`);
  } else expect(a, path).toEqual(b);
}

describe('snapshot', () => {
  it('survives the round trip', () => {
    const s = snap();
    const back = decodeSnapshot(encodeSnapshot(s))!;
    expectClose(back, s);
    expect(Math.abs(back.karts[0].x - 12.345)).toBeLessThan(1 / 256);
    expect(back.boxes).toEqual(s.boxes);
  });

  it('is small: 12 karts with 100 boxes and 12 peels stay in one network packet', () => {
    const entities = Array.from({ length: 12 }, (_, i) => ({ ...snap().entities[0], uid: i }));
    const bytes = encodeSnapshot(snap({ karts: Array.from({ length: 12 }, (_, i) => kart(i, { place: i + 1 })), boxes: new Array(100).fill(true), entities })).byteLength;
    expect(bytes).toBeLessThan(650);
  });

  it('clamps numbers that do not fit instead of wrapping around', () => {
    const k = decodeSnapshot(encodeSnapshot(snap({ karts: [kart(0, { speed: 1e9, x: Number.NaN, z: -1e9, lap: -3 })] })))!.karts[0];
    expect(k.speed).toBeCloseTo(327.67);
    expect(k.x).toBe(0);
    expect(k.z).toBeLessThan(-32000);
    expect(k.lap).toBe(0);
  });

  it('refuses anything malformed', () => {
    const good = new Uint8Array(encodeSnapshot(snap()));
    for (const x of [null, undefined, 'hello', 5, {}, new ArrayBuffer(0), new ArrayBuffer(8)]) expect(decodeSnapshot(x)).toBeNull();
    for (let n = 0; n < good.length; n++) expect(decodeSnapshot(good.slice(0, n)), `cut at ${n}`).toBeNull();
    expect(decodeSnapshot(new Uint8Array([...good, 0]))).toBeNull(); // trailing rubbish
    const edit = (at: number, v: number) => {
      const b = good.slice();
      b[at] = v;
      return decodeSnapshot(b);
    };
    expect(edit(0, 0)).toBeNull(); // not a snapshot
    expect(edit(1, 99)).toBeNull(); // another version
    expect(edit(19, 0)).toBeNull(); // no karts
    expect(edit(19, 200)).toBeNull(); // too many karts
    expect(edit(20, 99)).toBeNull(); // slot out of range
    expect(edit(20, 5)).toBeNull(); // the same slot twice
  });

  it('never throws and never lets a bad value through, whatever the bytes', () => {
    const good = new Uint8Array(encodeSnapshot(snap()));
    let seed = 1;
    const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    for (let i = 0; i < 20000; i++) {
      const b = good.slice();
      for (let j = 0; j < 3; j++) b[Math.floor(rnd() * b.length)] = Math.floor(rnd() * 256);
      const s = decodeSnapshot(b);
      if (!s) continue;
      for (const k of s.karts) {
        expect([k.x, k.y, k.z, k.heading, k.speed, k.size, k.steer].every(Number.isFinite)).toBe(true);
        expect(k.place >= 1 && k.place <= s.karts.length && k.driftTier <= 2 && Math.abs(k.driftDir) <= 1).toBe(true);
      }
    }
  });

  it('orders sequence numbers, also across the wrap', () => {
    expect(isNewer(5, 4)).toBe(true);
    expect(isNewer(4, 4)).toBe(false);
    expect(isNewer(3, 4)).toBe(false);
    expect(isNewer(1, 0xffffffff)).toBe(true);
  });
});
