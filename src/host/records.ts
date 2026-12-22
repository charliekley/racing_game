/**
 * Track records: the best lap and the best race of a PERSON on every track, kept in this browser
 * (localStorage: small strings per website that survive reloads). Bots never set records.
 *
 * A record belongs to one version of a track: the key contains the length and lap count, so after a track is
 * rebuilt its old times no longer count.
 */

export interface RecordEntry {
  /** Seconds. */
  time: number;
  name: string;
}

export interface TrackRecords {
  lap?: RecordEntry;
  race?: RecordEntry;
}

/** What identifies a track version. */
export interface RecordTrack {
  name: string;
  laps: number;
  /** Lap length in metres. */
  length: number;
}

/** One person's result. */
export interface RecordRun {
  name: string;
  bestLap: number | null;
  /** null = did not finish, or the race had another number of laps than the track normally has. */
  raceTime: number | null;
}

/** The part of localStorage that is used (so tests can pass a plain object). */
type Store = Pick<Storage, 'getItem' | 'setItem'>;

const KEY = 'tiltkart.records';
const keyOf = (t: RecordTrack): string => `${t.name}|${t.laps}|${Math.round(t.length)}`;

/** Saved text may be old or damaged: keep only well-formed entries. */
function entryOf(x: unknown): RecordEntry | undefined {
  const e = x as { time?: unknown; name?: unknown } | null;
  return e && typeof e.time === 'number' && Number.isFinite(e.time) && e.time > 0 && typeof e.name === 'string' ? { time: e.time, name: e.name.slice(0, 20) } : undefined;
}

export class RecordBook {
  private readonly all = new Map<string, TrackRecords>();

  constructor(private readonly store: Store | null) {
    try {
      const saved: unknown = JSON.parse(store?.getItem(KEY) ?? '{}');
      for (const [k, v] of Object.entries(saved ?? {})) {
        const r = v as { lap?: unknown; race?: unknown } | null;
        this.all.set(k, { lap: entryOf(r?.lap), race: entryOf(r?.race) });
      }
    } catch {
      /* damaged or blocked storage: start empty */
    }
  }

  get(track: RecordTrack): TrackRecords {
    return this.all.get(keyOf(track)) ?? {};
  }

  /**
   * Enter the results of one race. Returns which runs now hold a NEW record (index into `runs`, or null).
   * The very first time on a track is a record too.
   */
  submit(track: RecordTrack, runs: readonly RecordRun[]): { lap: number | null; race: number | null } {
    const now = this.get(track);
    const fastest = (timeOf: (r: RecordRun) => number | null, old?: RecordEntry): number | null => {
      let best: number | null = null;
      runs.forEach((r, i) => {
        const t = timeOf(r);
        if (t !== null && t > 0 && t < (best === null ? (old?.time ?? Infinity) : timeOf(runs[best])!)) best = i;
      });
      return best;
    };
    const lap = fastest((r) => r.bestLap, now.lap);
    const race = fastest((r) => r.raceTime, now.race);
    if (lap === null && race === null) return { lap, race };
    this.all.set(keyOf(track), {
      lap: lap === null ? now.lap : { time: runs[lap].bestLap!, name: runs[lap].name },
      race: race === null ? now.race : { time: runs[race].raceTime!, name: runs[race].name },
    });
    try {
      this.store?.setItem(KEY, JSON.stringify(Object.fromEntries(this.all)));
    } catch {
      /* storage full or blocked: the records last until the page is closed */
    }
    return { lap, race };
  }
}
