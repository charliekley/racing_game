/**
 * One-shot sound PRIORITIES: who may make a sound when a lot is going on.
 *
 * WHY (the "sounds are cutting out a crap ton" playtest, 12 racers, 4 humans): every kart's event made a
 * one-shot (bots' hops, drift sparks, tricks, landings, bumps, item pick-ups, laps...), each one 3 to 15 Web Audio
 * nodes. In a pack of 12 that was dozens of overlapping one-shots, so
 *   1. the audio thread ran out of time now and then (a late block = a gap / crackle: "cutting out"),
 *   2. the shared cap (28 at once) filled up with BOT sounds, and then the quieter sounds of the PLAYERS
 *      (gain < 0.6: landings, light bumps, drafting) were the ones skipped, and
 *   3. all of it hit the master compressor, which pulled the MUSIC down with every burst (pumping).
 *
 * The rules now, from most to least important:
 *   - Music: its own path that the effects' compressor never touches (engine.ts), never dropped.
 *   - 'top'   race / UI sounds (countdown, GO, the jingles) and 'player' sounds (each human's own kart: engine,
 *     drift, boost, items, being hit) always play; when the cap is full they take the place of a bot's sound.
 *   - 'other' = bots' sounds: at most `maxOther` at once, only from bots near a human (they fade with distance),
 *     rate-limited (the same sound from bots at most every `otherSameGap` s, any bot sound every `otherGap` s),
 *     never into the slots kept free for the players, and the first to go: a closer bot replaces the farthest.
 * Pure bookkeeping (no Web Audio) in `OneShotMixer`; `OneShotPlayer` plays the admitted ones.
 */
import type { Cue, CuePriority, SoundId } from './mapping';
import { SYNTHS, type SynthEnv } from './synth';

export const MIX = {
  /** At most this many one-shots of any kind at once. */
  maxShots: 24,
  /** Of those, this many are kept free for 'top' / 'player' sounds: bots never fill them. */
  playerReserve: 8,
  /** At most this many bot one-shots at once. */
  maxOther: 4,
  /** Seconds between two bot one-shots of the same sound (eight bots tricking off one ramp make one "trick"). */
  otherSameGap: 0.35,
  /** Seconds between any two bot one-shots. */
  otherGap: 0.07,
  /** A bot further than this (m) from every human makes no one-shot sounds at all. */
  otherMaxDist: 70,
  /** Bot one-shot loudness falls off with distance: gain / (1 + dist / otherRolloff). */
  otherRolloff: 18,
  /** A new bot sound replaces the farthest playing one only if it is at least this much closer (m). */
  stealMargin: 8,
  /** When the cap is full (only player/top sounds playing), player sounds quieter than this are skipped. */
  quietWhenFull: 0.45,
};
export type MixLimits = typeof MIX;

/** A one-shot that is playing (or scheduled). */
export interface Shot {
  id: SoundId;
  prio: CuePriority;
  /** Bots: distance (m) to the nearest human, for "farthest goes first". */
  dist: number;
  start: number;
  end: number;
  /** Nodes it uses (for the stats / tests). */
  nodes: number;
  /** Cut it short (fade out quickly). Only bot shots can be cut. */
  stop?: () => void;
}

export class OneShotMixer {
  private active: Shot[] = [];
  private lastOther = -Infinity;
  private lastOtherById = new Map<SoundId, number>();
  readonly stats = { played: 0, playerPlayed: 0, otherPlayed: 0, playerDropped: 0, otherDropped: 0, stolen: 0, peakShots: 0, peakOther: 0, peakNodes: 0 };

  constructor(private readonly limits: MixLimits = MIX) {}

  /** Forget finished shots. */
  private prune(now: number): void {
    if (this.active.some((s) => s.end <= now)) this.active = this.active.filter((s) => s.end > now);
  }

  /** The bot shot to give up first: the farthest, then the oldest. */
  private victim(): Shot | undefined {
    let v: Shot | undefined;
    for (const s of this.active) if (s.prio === 'other' && s.stop && (!v || s.dist > v.dist || (s.dist === v.dist && s.start < v.start))) v = s;
    return v;
  }

  private steal(v: Shot): void {
    v.stop?.();
    this.active.splice(this.active.indexOf(v), 1);
    this.stats.stolen++;
  }

  /**
   * May this cue play now? Returns the gain to play it at, or null to skip it. A 'top' / 'player' cue may take the
   * place of a bot shot (stopping it); a bot cue may take the place of a farther bot shot.
   */
  admit(cue: Pick<Cue, 'id' | 'gain'>, prio: CuePriority, dist: number | undefined, now: number): number | null {
    this.prune(now);
    const L = this.limits;
    if (prio !== 'other') {
      if (this.active.length >= L.maxShots) {
        const v = this.victim();
        if (v) this.steal(v);
        else if (prio === 'player' && cue.gain < L.quietWhenFull) {
          this.stats.playerDropped++;
          return null;
        }
      }
      return cue.gain;
    }
    // --- A bot's sound ---
    const d = Math.max(0, dist ?? 0);
    const gain = cue.gain / (1 + d / L.otherRolloff);
    const drop = () => {
      this.stats.otherDropped++;
      return null;
    };
    if (d > L.otherMaxDist || gain < 0.02) return drop();
    if (now - this.lastOther < L.otherGap) return drop();
    if (now - (this.lastOtherById.get(cue.id) ?? -Infinity) < L.otherSameGap) return drop();
    if (this.active.length >= L.maxShots - L.playerReserve) return drop();
    if (this.active.filter((s) => s.prio === 'other').length >= L.maxOther) {
      const v = this.victim();
      if (!v || v.dist < d + L.stealMargin) return drop();
      this.steal(v);
    }
    this.lastOther = now;
    this.lastOtherById.set(cue.id, now);
    return gain;
  }

  /** Register a shot that was just started. */
  add(shot: Shot): void {
    this.active.push(shot);
    this.stats.played++;
    if (shot.prio === 'other') this.stats.otherPlayed++;
    else this.stats.playerPlayed++;
    const other = this.active.filter((s) => s.prio === 'other').length;
    this.stats.peakShots = Math.max(this.stats.peakShots, this.active.length);
    this.stats.peakOther = Math.max(this.stats.peakOther, other);
    this.stats.peakNodes = Math.max(this.stats.peakNodes, this.liveNodes(shot.start));
  }

  /** One-shots playing at `now` (all, and bots'). */
  live(now: number): { shots: number; other: number; nodes: number } {
    this.prune(now);
    return { shots: this.active.length, other: this.active.filter((s) => s.prio === 'other').length, nodes: this.liveNodes(now) };
  }

  private liveNodes(now: number): number {
    let n = 0;
    for (const s of this.active) if (s.end > now) n += s.nodes;
    return n;
  }
}

/** Counts the nodes a synth creates (wraps the context's factory methods for the duration of one call). */
function countingCtx(ctx: BaseAudioContext): { ctx: BaseAudioContext; count: () => number } {
  let n = 0;
  const wrap = new Proxy(ctx, {
    get(target, key) {
      const v = Reflect.get(target, key, target);
      if (typeof v !== 'function') return v;
      if (typeof key === 'string' && key.startsWith('create')) {
        return (...args: unknown[]) => {
          n++;
          return (v as (...a: unknown[]) => unknown).apply(target, args);
        };
      }
      return (v as (...a: unknown[]) => unknown).bind(target);
    },
  });
  return { ctx: wrap, count: () => n };
}

/**
 * Plays admitted one-shots. Player and race sounds go straight into `sfxOut`; each bot sound gets its own small
 * gain node into `otherOut` (a quieter bus) so it can be faded out early when something more important needs room.
 */
export class OneShotPlayer {
  readonly mixer: OneShotMixer;

  constructor(
    private readonly ctx: BaseAudioContext,
    private readonly sfxOut: AudioNode,
    private readonly otherOut: AudioNode,
    private readonly noise: AudioBuffer,
    private readonly sample: (id: SoundId) => AudioBuffer | null = () => null,
    limits: MixLimits = MIX,
  ) {
    this.mixer = new OneShotMixer(limits);
  }

  /** Play `cue` at time `t` (>= now) if the priorities allow it. `dist` = the bot's distance to the nearest human. */
  play(cue: Cue, t: number, dist?: number): boolean {
    const ctx = this.ctx;
    const prio = cue.prio ?? 'top';
    const gain = this.mixer.admit(cue, prio, dist, ctx.currentTime);
    if (gain === null) return false;
    let out = this.sfxOut;
    let cut: GainNode | null = null;
    if (prio === 'other') {
      cut = ctx.createGain();
      cut.connect(this.otherOut);
      out = cut;
    }
    const counting = countingCtx(ctx);
    const buf = this.sample(cue.id);
    let dur: number;
    if (buf) {
      const src = counting.ctx.createBufferSource();
      src.buffer = buf;
      src.playbackRate.value = cue.rate;
      const g = counting.ctx.createGain();
      g.gain.value = gain;
      src.connect(g).connect(out);
      src.start(t);
      dur = buf.duration / cue.rate;
    } else {
      const env: SynthEnv = { ctx: counting.ctx, out, noise: this.noise };
      dur = SYNTHS[cue.id](env, t, gain, cue.rate);
    }
    const stop = cut
      ? () => {
          const now = ctx.currentTime;
          cut!.gain.setTargetAtTime(0, now, 0.02); // a quick fade, not a click
          setTimeout(() => cut!.disconnect(), 200);
        }
      : undefined;
    this.mixer.add({ id: cue.id, prio, dist: dist ?? 0, start: t, end: t + dur, nodes: counting.count() + (cut ? 1 : 0), stop });
    return true;
  }
}
