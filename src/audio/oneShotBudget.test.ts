/**
 * One-shot sound budget in a real 12-racer race (4 "humans" + 8 bots, all driven by the bot AI so the race is
 * busy). The sim's events go through the sound mapping and are played on a FAKE AudioContext that only counts
 * nodes, once the OLD way (every cue, one shared cap of 28, quiet ones skipped when full) and once through the
 * new priority mixer (mixer.ts). See mixer.ts for why this matters.
 */
import { describe, expect, it } from 'vitest';
import { TRACKS } from '../track';
import { BotPack } from '../sim/bots';
import { botLoadoutFor } from '../sim/classes';
import { SIM_DT } from '../sim/config';
import { Track } from '../sim/track';
import { World, type WorldEvent } from '../sim/world';
import { rawSoundsForEvent, soundsForEvent, type Cue, type MapContext } from './mapping';
import { MIX, OneShotPlayer } from './mixer';
import { SYNTHS } from './synth';

/** A fake AudioContext: every node and param method exists and does nothing; `currentTime` is set by the test. */
function fakeCtx() {
  const counts = { nodes: 0 };
  const param = () => ({
    value: 0,
    setTargetAtTime() {}, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {},
    cancelScheduledValues() {}, setValueCurveAtTime() {},
  });
  const node = (): Record<string, unknown> => {
    counts.nodes++;
    const n: Record<string, unknown> = {
      connect: (d: unknown) => d, disconnect() {}, start() {}, stop() {}, type: '', loop: false, buffer: null, curve: null,
    };
    for (const k of ['gain', 'frequency', 'detune', 'Q', 'pan', 'playbackRate', 'delayTime', 'threshold', 'ratio', 'knee', 'attack', 'release']) n[k] = param();
    return n;
  };
  const ctx: Record<string, unknown> = { currentTime: 0, sampleRate: 48000 };
  for (const k of ['createGain', 'createOscillator', 'createBiquadFilter', 'createStereoPanner', 'createBufferSource', 'createWaveShaper', 'createDelay', 'createConvolver', 'createDynamicsCompressor']) ctx[k] = node;
  ctx.createBuffer = () => ({ getChannelData: () => new Float32Array(16), duration: 1 });
  return { ctx: ctx as unknown as AudioContext & { currentTime: number }, counts };
}

const HUMANS = new Set([0, 1, 2, 3]);
const mapCtx: MapContext = { isHuman: (s) => HUMANS.has(s), totalLaps: 3 };

interface Frame { t: number; events: WorldEvent[]; dist: Map<number, number> }

/** Record `seconds` of a 12-kart race (from the start lights): events per tick and each bot's distance to the nearest "human". */
function recordRace(seconds: number): Frame[] {
  const track = new Track(TRACKS[0]);
  const world = new World(track, track);
  const slots = Array.from({ length: 12 }, (_, i) => i);
  world.startRace(slots, 3, new Map(slots.map((s) => [s, botLoadoutFor(s)])));
  const pack = new BotPack('normal');
  const frames: Frame[] = [];
  for (let i = 0; i < seconds / SIM_DT; i++) {
    const events = world.tick((slot) => pack.input(world, slot));
    const dist = new Map<number, number>();
    for (const [slot, k] of world.karts) {
      if (HUMANS.has(slot)) continue;
      let d = Infinity;
      for (const h of HUMANS) {
        const hk = world.karts.get(h)!;
        d = Math.min(d, Math.hypot(hk.pos.x - k.pos.x, hk.pos.z - k.pos.z));
      }
      dist.set(slot, d);
    }
    frames.push({ t: i * SIM_DT, events, dist });
  }
  return frames;
}

/** The old engine: every cue (bots' chatter too) into one pool of 28; when full, cues quieter than 0.6 are skipped. */
function legacy(frames: Frame[]) {
  const { ctx, counts } = fakeCtx();
  const env = { ctx, out: {} as AudioNode, noise: {} as AudioBuffer };
  let active: { end: number; nodes: number; human: boolean }[] = [];
  const s = { played: 0, playerDropped: 0, otherPlayed: 0, peakShots: 0, peakNodes: 0, nodeSum: 0, samples: 0 };
  for (const f of frames) {
    ctx.currentTime = f.t;
    active = active.filter((a) => a.end > f.t);
    for (const e of f.events) {
      for (const cue of rawSoundsForEvent(e, mapCtx)) {
        if (cue.gain <= 0.01) continue;
        const human = cue.prio !== 'other';
        if (active.length >= 28 && cue.gain < 0.6) {
          if (human) s.playerDropped++;
          continue;
        }
        const before = counts.nodes;
        const dur = SYNTHS[cue.id](env, f.t + 0.01, cue.gain, cue.rate);
        active.push({ end: f.t + 0.01 + dur, nodes: counts.nodes - before, human });
        s.played++;
        if (!human) s.otherPlayed++;
      }
    }
    const nodes = active.reduce((a, x) => a + x.nodes, 0);
    s.peakShots = Math.max(s.peakShots, active.length);
    s.peakNodes = Math.max(s.peakNodes, nodes);
    s.nodeSum += nodes;
    s.samples++;
  }
  return { ...s, meanNodes: s.nodeSum / s.samples };
}

/** The new engine: soundsForEvent (bots' chatter filtered) through the priority mixer. */
function prioritized(frames: Frame[]) {
  const { ctx } = fakeCtx();
  const player = new OneShotPlayer(ctx, {} as AudioNode, {} as AudioNode, {} as AudioBuffer);
  let nodeSum = 0;
  let maxOtherSeen = 0;
  const offered = { player: 0 };
  for (const f of frames) {
    ctx.currentTime = f.t;
    for (const e of f.events) {
      for (const cue of soundsForEvent(e, mapCtx) as Cue[]) {
        if (cue.prio !== 'other') offered.player++;
        player.play(cue, f.t + 0.01, cue.slot !== undefined ? f.dist.get(cue.slot) : undefined);
      }
    }
    const live = player.mixer.live(f.t);
    nodeSum += live.nodes;
    maxOtherSeen = Math.max(maxOtherSeen, live.other);
  }
  return { ...player.mixer.stats, offered, maxOtherSeen, meanNodes: nodeSum / frames.length };
}

describe('one-shot budget in a 12-racer race', () => {
  const frames = recordRace(75);

  it('the race is busy (lots of bot events)', () => {
    const cues = frames.flatMap((f) => f.events.flatMap((e) => rawSoundsForEvent(e, mapCtx)));
    expect(cues.filter((c) => c.prio === 'other').length).toBeGreaterThan(200);
  });

  it('bots use a small budget, players never lose a sound to them, and far fewer nodes are live', () => {
    const old = legacy(frames);
    const now = prioritized(frames);
    console.info(
      `12 racers, 75 s: OLD ${old.played} one-shots (${old.otherPlayed} from bots), peak ${old.peakShots} at once, ` +
        `peak ${old.peakNodes} / mean ${old.meanNodes.toFixed(1)} live nodes, ${old.playerDropped} player sounds skipped | ` +
        `NEW ${now.played} one-shots (${now.otherPlayed} from bots, ${now.otherDropped} bot cues skipped, ${now.stolen} cut short), ` +
        `peak ${now.peakShots} at once (bots ${now.peakOther}), peak ${now.peakNodes} / mean ${now.meanNodes.toFixed(1)} live nodes, ` +
        `${now.playerDropped} player sounds skipped`,
    );
    expect(now.peakOther).toBeLessThanOrEqual(4);
    expect(now.maxOtherSeen).toBeLessThanOrEqual(4);
    expect(now.playerDropped).toBe(0);
    expect(now.playerPlayed).toBe(now.offered.player); // every player / race sound played
    expect(now.otherPlayed).toBeLessThan(old.otherPlayed / 3);
    // (The players' own sounds are most of what is left, and they all still play.)
    expect(now.meanNodes).toBeLessThan(old.meanNodes * 0.75);
    // A fixed limit: the old engine's peak swings a lot with which cues happen to land together.
    expect(now.peakNodes).toBeLessThan(160);
    expect(now.peakShots).toBeLessThan(old.peakShots);
  });
});

describe('priority mixer rules', () => {
  const cue = (prio: Cue['prio'], id: Cue['id'] = 'trick', gain = 0.35): Cue => ({ id, gain, rate: 1, prio, slot: 5 });

  it('at most 4 bot sounds at once; a closer bot replaces the farthest, a farther one is skipped', () => {
    const { ctx } = fakeCtx();
    // (No minimum gap between bot sounds here, so all of them can come at the same moment.)
    const p = new OneShotPlayer(ctx, {} as AudioNode, {} as AudioNode, {} as AudioBuffer, undefined, { ...MIX, otherGap: 0 });
    const ids = ['wall', 'bump', 'trick', 'boostPad'] as const;
    ids.forEach((id, i) => expect(p.play(cue('other', id), 0, 40 + i)).toBe(true));
    expect(p.play(cue('other', 'useDash'), 0, 60)).toBe(false); // farther than all of them
    expect(p.play(cue('other', 'useSlick'), 0, 5)).toBe(true); // closer: the farthest (43 m) gives way
    expect(p.mixer.stats.stolen).toBe(1);
    expect(p.mixer.live(0).other).toBe(4);
  });

  it('rate-limits the same bot sound, and bots far from every player are silent', () => {
    const { ctx } = fakeCtx();
    const p = new OneShotPlayer(ctx, {} as AudioNode, {} as AudioNode, {} as AudioBuffer);
    expect(p.play(cue('other', 'trick'), 0, 10)).toBe(true);
    ctx.currentTime = 0.1;
    expect(p.play(cue('other', 'trick'), 0.1, 10)).toBe(false); // eight bots off one ramp: one trick sound
    ctx.currentTime = 1;
    expect(p.play(cue('other', 'trick'), 1, 200)).toBe(false); // too far away
  });

  it('player sounds always play: when the pool is full they take a bot sound\'s place', () => {
    const { ctx } = fakeCtx();
    const p = new OneShotPlayer(ctx, {} as AudioNode, {} as AudioNode, {} as AudioBuffer);
    p.play(cue('other', 'wall'), 0, 10);
    for (let i = 0; i < 23; i++) expect(p.play({ id: 'land', gain: 0.9, rate: 1, prio: 'player' }, 0)).toBe(true);
    expect(p.mixer.live(0).shots).toBe(24);
    expect(p.play({ id: 'hit', gain: 0.3, rate: 1, prio: 'player' }, 0)).toBe(true); // replaces the bot's wall hit
    expect(p.mixer.stats.stolen).toBe(1);
    expect(p.play(cue('other', 'bump'), 0.2, 1)).toBe(false); // bots never take the players' reserve
  });

  it('bot sounds are quieter with distance', () => {
    const { ctx } = fakeCtx();
    const a = new OneShotPlayer(ctx, {} as AudioNode, {} as AudioNode, {} as AudioBuffer).mixer.admit(cue('other'), 'other', 0, 0)!;
    const b = new OneShotPlayer(ctx, {} as AudioNode, {} as AudioNode, {} as AudioBuffer).mixer.admit(cue('other'), 'other', 36, 0)!;
    expect(b).toBeLessThan(a / 2.5);
  });
});
