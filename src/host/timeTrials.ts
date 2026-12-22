/**
 * Time trial times: the best run of every person on every track, and the ghost of the fastest one.
 *
 * Two places:
 *  - this browser (localStorage), always;
 *  - the shared online list (timesOnline.ts), when it is set up and reachable. Then everybody who opens the game, on any
 *    laptop, sees the same times and races the same ghost.
 * Times driven while offline are sent the next time the track is opened.
 *
 * One line per NAME: a person who plays on two laptops under the same name has one time.
 */
import { sanitizeLoadout, type Loadout } from '../shared/characters';
import { parseGhost, type Ghost } from '../shared/ghost';
import { sanitizeName } from '../shared/protocol';
import type { OnlineTimes } from './timesOnline';

export interface TrialTrack {
  name: string;
  laps: number;
  /** Lap length in metres. */
  length: number;
  mirror: boolean;
}

export interface TrialRow {
  name: string;
  time: number;
  loadout: Loadout;
}
/** A line of the online list; `who` is its key in the database. */
export type OnlineRow = TrialRow & { who: string };
/** A time on this laptop. `sent` = the online list has had it, so if it is missing there, somebody deleted it. */
type LocalRow = TrialRow & { sent?: boolean };

type Store = Pick<Storage, 'getItem' | 'setItem'>;

/** Raise when the driving itself changes so much that old times are out of reach (or too easy). */
const PHYSICS_VERSION = 1;
export const BOARD_SIZE = 10;

/** The name of a list: a track version. A rebuilt track (other length) starts an empty list. */
export function trialKey(t: TrialTrack): string {
  const slug = t.name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  return `${slug}-${t.laps}x${Math.round(t.length)}${t.mirror ? '-mirror' : ''}-v${PHYSICS_VERSION}`;
}

export const sameName = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();

export function parseRow(x: unknown): TrialRow | null {
  const o = x as Record<string, unknown> | null;
  if (typeof o !== 'object' || o === null || typeof o.time !== 'number' || !(o.time > 0 && o.time < 3600)) return null;
  return { name: sanitizeName(o.name), time: o.time, loadout: sanitizeLoadout(o.loadout as Loadout) };
}

/** Best time per name, fastest first. */
export function mergeRows<R extends TrialRow>(...lists: readonly (readonly R[])[]): R[] {
  const best = new Map<string, R>();
  for (const r of lists.flat()) {
    const k = r.name.toLowerCase();
    if (!best.has(k) || r.time < best.get(k)!.time) best.set(k, r);
  }
  return [...best.values()].sort((a, b) => a.time - b.time);
}

export class TimeTrials {
  /** What we know of the online lists, by track key. */
  private readonly online = new Map<string, TrialRow[]>();
  private readonly ghosts = new Map<string, Ghost>();
  /** Called when a list or a ghost changed (an answer from the internet arrived). */
  onChange: (key: string) => void = () => undefined;

  constructor(
    private readonly store: Store | null,
    private readonly net: OnlineTimes | null,
  ) {}

  private read(name: string): unknown {
    try {
      return JSON.parse(this.store?.getItem(name) ?? 'null');
    } catch {
      return null; // damaged or blocked storage
    }
  }

  private write(name: string, value: unknown): void {
    try {
      this.store?.setItem(name, JSON.stringify(value));
    } catch {
      /* full or blocked: the online list still has it */
    }
  }

  private localRows(key: string): LocalRow[] {
    const x = this.read(`tiltkart.times.${key}`);
    if (!Array.isArray(x)) return [];
    return mergeRows(x.flatMap((r): LocalRow[] => {
      const row = parseRow(r);
      return row ? [(r as LocalRow).sent === true ? { ...row, sent: true } : row] : [];
    }));
  }

  private localGhost(key: string): Ghost | null {
    return parseGhost(this.read(`tiltkart.ghost.${key}`));
  }

  /** The list to show. `shared` = it includes everybody's times, not just this laptop's. */
  board(t: TrialTrack): { rows: TrialRow[]; shared: boolean } {
    const key = trialKey(t);
    const net = this.online.get(key);
    return { rows: mergeRows<TrialRow>(net ? this.localRows(key).filter((r) => !r.sent) : this.localRows(key), net ?? []), shared: net !== undefined };
  }

  /** The fastest run we have a recording of. */
  ghost(t: TrialTrack): Ghost | null {
    const key = trialKey(t);
    const mine = this.localGhost(key);
    const net = this.ghosts.get(key);
    return mine && (!net || mine.time <= net.time) ? mine : (net ?? null);
  }

  /**
   * Fetch the online list and ghost, and send what this laptop has that is new or better. Never throws; offline just
   * changes nothing. The online list has the last word: a line that was deleted there is forgotten here too.
   */
  async refresh(t: TrialTrack): Promise<void> {
    if (!this.net) return;
    const key = trialKey(t);
    try {
      let rows = await this.net.rows(key);
      const unsent = this.localRows(key).filter((r) => !r.sent);
      const done: TrialRow[] = [];
      for (const r of unsent) {
        // (Refused = the list has a faster time under this name. Either way it has been dealt with.)
        await this.net.sendRow(key, r);
        done.push(r);
      }
      if (done.length) rows = await this.net.rows(key);
      rows.sort((a, b) => a.time - b.time);
      const lowest = rows.length < BOARD_SIZE ? Infinity : rows[rows.length - 1].time; // (we only get the top of the list)
      const deleted = (r: TrialRow) => r.time < lowest && !rows.some((o) => sameName(o.name, r.name));
      // Read again: a race may have ended while we waited.
      const now = this.localRows(key).map((r) => (r.sent || done.some((d) => sameName(d.name, r.name) && d.time === r.time) ? { ...r, sent: true } : r));
      this.write(`tiltkart.times.${key}`, now.filter((r) => !r.sent || !deleted(r)));
      this.online.set(key, rows);
      await this.refreshGhost(key, rows);
      this.onChange(key);
    } catch (err) {
      console.warn('Online times unavailable', err);
    }
  }

  /** A ghost only counts while its time is in the list: deleting the line removes the ghost with it. */
  private async refreshGhost(key: string, rows: readonly OnlineRow[]): Promise<void> {
    const net = this.net!;
    const lineOf = (g: Ghost, who?: string) => rows.find((r) => Math.abs(r.time - g.time) < 1e-6 && (who === undefined ? sameName(r.name, g.name) : r.who === who));
    const known = this.ghosts.get(key);
    let theirs = known && known.time === rows[0]?.time && lineOf(known) ? known : null;
    if (!theirs) {
      const got = rows.length ? await net.ghost(key) : null;
      const line = got && lineOf(got.ghost, got.who);
      theirs = line ? { ...got.ghost, name: line.name } : null; // (a name corrected in the database shows here too)
    }
    const mine = this.localGhost(key);
    if (mine && !lineOf(mine)) {
      // Deleted (or renamed) online, unless its time has not been sent yet.
      if (!this.localRows(key).some((r) => !r.sent && sameName(r.name, mine.name) && r.time === mine.time)) this.write(`tiltkart.ghost.${key}`, null);
    } else if (mine && (!theirs || mine.time < theirs.time)) {
      if (await net.sendGhost(key, mine)) theirs = mine;
    }
    if (theirs) this.ghosts.set(key, theirs);
    else this.ghosts.delete(key);
  }

  /**
   * Enter finished runs. Returns for each run whether it is that person's best (`best`) and the best of all (`first`).
   * Saved here at once; the online list follows with `refresh`.
   */
  submit(t: TrialTrack, finished: readonly (TrialRow & { laps: number[]; data: string | null })[]): { best: boolean; first: boolean }[] {
    const runs = finished.map((r) => ({ ...r, time: Math.round(r.time * 1000) / 1000 })); // (whole milliseconds, like the online list, so equal times compare equal)
    const key = trialKey(t);
    const before = this.board(t).rows;
    const record = Math.min(before[0]?.time ?? Infinity, ...runs.map((r) => r.time));
    const result = runs.map((r) => ({
      best: r.time < (before.find((b) => sameName(b.name, r.name))?.time ?? Infinity),
      first: r.time === record && r.time < (before[0]?.time ?? Infinity),
    }));
    this.write(`tiltkart.times.${key}`, mergeRows<LocalRow>(this.localRows(key), runs.map(({ name, time, loadout }) => ({ name, time, loadout }))));
    // Keep a recording if it beats every ghost we have.
    const old = this.ghost(t)?.time ?? Infinity;
    const fastest = runs.filter((r) => r.data !== null && r.time < old).sort((a, b) => a.time - b.time)[0];
    if (fastest) this.write(`tiltkart.ghost.${key}`, { name: fastest.name, time: fastest.time, loadout: fastest.loadout, laps: fastest.laps, data: fastest.data });
    return result;
  }
}
