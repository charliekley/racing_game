/**
 * Playback: turns snapshots that arrive unevenly (the internet delivers packets early, late or not at all) into
 * smooth motion.
 *
 * Idea ("jitter buffer" + interpolation): the screen shows the race a tiny bit in the past, so that there is nearly
 * always a snapshot on BOTH sides of the moment being shown, and draws a blend of the two. The time axis is the
 * host's simulation tick (60 per second), so slow motion and pauses come out right by themselves.
 *
 * The distance behind the newest snapshot (the "lead") is held near `target` by playing up to a third faster or
 * slower, never by jumping. `target` starts at 40 ms and grows a little each time we ran out of snapshots (a bad
 * network), then slowly shrinks again. If a packet is lost we carry on in a straight line for up to 0.1 s.
 *
 * Pure logic (no clock, no network of its own), so it is unit-tested.
 */
import { isNewer } from '../shared/net/snapshot';

const TICKS_PER_SECOND = 60;
/** Limits of the wanted lead, in ticks: 40 ms .. 200 ms. */
const MIN_TARGET = 2.4;
const MAX_TARGET = 12;
/** Further behind than this (ticks): something stalled, jump to the present instead of racing through it. */
const JUMP = 45;
/** Longest straight-line guess past the newest snapshot (ticks). */
const MAX_GUESS = 6;
const KEEP = 40;

/** The part of a snapshot the playback itself needs. */
export interface Timed {
  seq: number;
  tick: number;
  rate: number;
}

/** Two snapshots and where the shown moment lies: 0 = at `a`, 1 = at `b`, above 1 = a straight-line guess past `b`. */
export interface Sample<T> {
  a: T;
  b: T;
  u: number;
}

export class Playback<T extends Timed> {
  private buf: T[] = [];
  private play = Number.NaN;
  private target = MIN_TARGET;
  private meanLead = MIN_TARGET;
  private lastSeq: number | null = null;
  /** Set when playback ran dry; one shortage raises the target once. */
  private dry = false;
  /** How often playback ran out of snapshots, and how many packets were thrown away as late (for the debug read-out). */
  readonly stats = { dry: 0, late: 0, received: 0 };

  /** The shown moment (ticks), or NaN before the first snapshot. */
  get now(): number {
    return this.play;
  }
  /** Milliseconds between the shown moment and the newest snapshot, averaged. */
  get delayMs(): number {
    return (this.meanLead / TICKS_PER_SECOND) * 1000;
  }
  get newest(): T | null {
    return this.buf[this.buf.length - 1] ?? null;
  }

  /** Forget the buffered snapshots (new race, or a new connection). */
  reset(): void {
    this.buf = [];
    this.play = Number.NaN;
    this.lastSeq = null;
    this.dry = false;
    this.target = this.meanLead = MIN_TARGET;
  }

  /** Returns false when the snapshot was dropped because a newer one is already here. */
  push(s: T): boolean {
    const last = this.newest;
    if ((this.lastSeq !== null && !isNewer(s.seq, this.lastSeq)) || (last && s.tick < last.tick)) {
      this.stats.late++;
      return false;
    }
    this.stats.received++;
    this.lastSeq = s.seq;
    if (last && s.tick === last.tick) this.buf[this.buf.length - 1] = s; // (standing still: keep only the latest)
    else this.buf.push(s);
    if (this.buf.length > KEEP) this.buf.shift();
    if (this.dry) {
      this.dry = false;
      this.stats.dry++;
      this.target = Math.min(MAX_TARGET, this.target + 0.6);
    }
    return true;
  }

  /** Move the shown moment on by `dt` real seconds and return what to draw (null until something arrived). */
  advance(dt: number): Sample<T> | null {
    const newest = this.newest;
    if (!newest) return null;
    if (Number.isNaN(this.play)) this.play = newest.tick - this.target; // (before the first snapshot: the picture waits there for a moment)

    let lead = newest.tick - this.play;
    if (lead > JUMP) {
      this.play = newest.tick - this.target;
      this.meanLead = lead = this.target;
    }
    this.meanLead += (lead - this.meanLead) * (1 - Math.exp(-dt / 0.4));
    this.target = Math.max(MIN_TARGET, this.target - 0.05 * dt);
    if (newest.rate > 0) {
      const speed = 1 + Math.max(-0.3, Math.min(0.35, (this.meanLead - this.target) * 0.08));
      this.play = Math.min(newest.tick + MAX_GUESS, this.play + dt * TICKS_PER_SECOND * newest.rate * speed);
      if (this.play > newest.tick + 1) this.dry = true;
    } else {
      this.play = Math.min(Math.max(newest.tick, this.play), this.play + dt * TICKS_PER_SECOND); // the host stands still: just catch up
    }
    return this.sample();
  }

  /** Show exactly the newest snapshot (the race is paused: everybody should see the same frozen picture). */
  toNewest(): Sample<T> | null {
    const newest = this.newest;
    if (!newest) return null;
    this.play = newest.tick;
    return this.sample();
  }

  private sample(): Sample<T> {
    // Drop what lies entirely in the past, but keep two so there is a direction to continue in.
    while (this.buf.length > 2 && this.buf[1].tick <= this.play) this.buf.shift();
    const a = this.buf[0];
    const b = this.buf[1] ?? a;
    const span = b.tick - a.tick;
    return { a, b, u: span > 0 ? Math.max(0, (this.play - a.tick) / span) : 1 };
  }
}
