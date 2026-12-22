import { describe, expect, it } from 'vitest';
import { Playback, type Timed } from './playback';

/** Host at 30 snapshots / s, screen at 60 frames / s, a delivery time per packet (null = lost). Returns the shown ticks. */
function run(seconds: number, delay: (i: number) => number | null, rateAt: (tick: number) => number = () => 1) {
  const p = new Playback<Timed>();
  const flying: { at: number; s: Timed }[] = [];
  const shown: { t: number; play: number; hostTick: number }[] = [];
  let tick = 0;
  let sent = -2;
  let seq = 0;
  for (let f = 0; f < seconds * 60; f++) {
    const t = f / 60;
    const rate = rateAt(tick);
    tick += rate;
    if (Math.floor(tick) - sent >= 2) {
      sent = Math.floor(tick);
      const d = delay(seq);
      seq++;
      if (d !== null) flying.push({ at: t + d, s: { seq, tick: sent, rate } });
    }
    for (const x of flying.filter((y) => y.at <= t)) {
      p.push(x.s);
      flying.splice(flying.indexOf(x), 1);
    }
    if (p.advance(1 / 60)) shown.push({ t, play: p.now, hostTick: tick });
  }
  return { p, shown };
}
/** Largest and smallest step (ticks) between two frames, after a second of settling. */
const steps = (shown: { play: number }[]) => shown.slice(60).map((s, i, a) => (i ? s.play - a[i - 1].play : 1));

describe('Playback', () => {
  it('runs smoothly about 40 ms behind on a perfect network', () => {
    const { p, shown } = run(6, () => 0.05);
    expect(p.stats.dry).toBe(0);
    expect(Math.min(...steps(shown))).toBeGreaterThan(0.9);
    expect(Math.max(...steps(shown))).toBeLessThan(1.1);
    const last = shown[shown.length - 1];
    const lagMs = ((last.hostTick - last.play) / 60) * 1000;
    expect(lagMs).toBeGreaterThan(70); // 50 ms trip + about 40
    expect(lagMs).toBeLessThan(115);
  });

  it('never runs backwards or freezes with jitter and 5 % loss', () => {
    const { shown } = run(20, (i) => (i % 20 === 7 ? null : 0.04 + ((i * 7919) % 13) * 0.002));
    expect(Math.min(...steps(shown))).toBeGreaterThan(0.5);
    expect(Math.max(...steps(shown))).toBeLessThan(1.6);
  });

  it('waits longer on a bad network, but not forever', () => {
    const { p, shown } = run(20, (i) => 0.05 + (i % 5 === 0 ? 0.12 : 0));
    expect(p.delayMs).toBeGreaterThan(50);
    const last = shown[shown.length - 1];
    expect((last.hostTick - last.play) / 60).toBeLessThan(0.4);
  });

  it('follows slow motion', () => {
    const { shown } = run(8, () => 0.03, (tick) => (tick > 200 && tick < 230 ? 0.3 : 1));
    for (const s of shown.slice(30)) expect(Math.abs(s.hostTick - s.play)).toBeLessThan(12); // (it learns of the change one packet late)
  });

  it('drops stale and repeated packets', () => {
    const p = new Playback<Timed>();
    expect(p.push({ seq: 2, tick: 10, rate: 1 })).toBe(true);
    expect(p.push({ seq: 1, tick: 8, rate: 1 })).toBe(false);
    expect(p.push({ seq: 2, tick: 10, rate: 1 })).toBe(false);
    expect(p.stats.late).toBe(2);
  });

  it('guesses at most 0.1 s ahead when nothing arrives, then stands still', () => {
    const p = new Playback<Timed>();
    p.push({ seq: 1, tick: 100, rate: 1 });
    p.push({ seq: 2, tick: 102, rate: 1 });
    for (let i = 0; i < 100; i++) p.advance(1 / 60);
    expect(p.now).toBe(108);
  });

  it('jumps to the present after a long gap, and stands still with the host', () => {
    const p = new Playback<Timed>();
    p.push({ seq: 1, tick: 100, rate: 1 });
    p.advance(1 / 60);
    p.push({ seq: 2, tick: 900, rate: 1 });
    p.advance(1 / 60);
    expect(p.now).toBeGreaterThan(890);
    p.push({ seq: 3, tick: 902, rate: 0 });
    for (let i = 0; i < 60; i++) p.advance(1 / 60);
    expect(p.now).toBe(902);
    expect(p.toNewest()!.b.tick).toBe(902);
  });
});
