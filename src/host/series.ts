/**
 * The race "series" state machine: which mode we are in, which track is next,
 * who has how many points, and who gets to choose. Pure logic (no DOM, no
 * network) so it can be unit tested; main.ts does the wiring.
 *
 * Three modes (picked on the first player's phone, or with the arrow keys on the host):
 *   single - one race on a chosen track, then back to the menu.
 *   gp     - Grand Prix: the tracks of a cup in order (shared/cups.ts), points by finishing place, final podium.

 *   knockout - one longer race: after every lap (from lap 2) the last kart is knocked out; the last one
 *            standing wins (rules in sim/knockout.ts). No points, like a single race.
 *   time   - time trial: against the clock and the ghost of the fastest run; the same track again until the menu owner leaves.
 *   loser  - after each race the last-place HUMAN picks the next track; the menu
 *            owner (P1) ends the series with STOP. Points are kept like in a GP.
 */
import { sanitizeMode, isOpenEnded, sanitizeTrackIndex, SERIES_MODES, type SeriesMode } from '../shared/protocol';

export { sanitizeMode, sanitizeTrackIndex, SERIES_MODES };
export type { SeriesMode };
export const DEFAULT_MODE: SeriesMode = 'single';

export const MODE_NAMES: Record<SeriesMode, string> = {
  single: 'Single race',
  gp: 'Grand Prix',
  loser: 'Loser picks',
  vote: 'Vote',
  time: 'Time trial',
  knockout: 'Knockout',
};

/**
 * Points per finishing place (index 0 = 1st) for the three normal field sizes.
 * Every place scores except the last, which always gets 0. Change the numbers here and everything follows.
 */
export const POINTS_TABLES: Readonly<Record<number, readonly number[]>> = {
  4: [10, 6, 3, 0],
  8: [10, 8, 6, 5, 4, 2, 1, 0],
  12: [12, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1, 0],
};

/**
 * Points for finishing `place` (1-based) in a field of `racers` karts.
 *  - Last place always scores 0 (also in odd field sizes, e.g. 1 racer = 0 points).
 *  - Fields of 4, 8 and 12 use POINTS_TABLES directly.
 *  - Any other size (1..12) uses the table of the nearest bigger size (above 12: the 12 table),
 *    cut to `racers` places with the last place set to 0. So 6 racers pay 10, 8, 6, 5, 4, 0 and 10 pay 12, 10, 9, 8, 7, 6, 5, 4, 3, 0.
 *    The numbers still descend, so a better place never scores less.
 */
export function pointsForPlace(place: number, racers = 4): number {
  if (place < 1 || place > racers) return 0;
  if (place === racers) return 0;
  const size = [4, 8, 12].find((n) => n >= racers) ?? 12;
  return POINTS_TABLES[size][place - 1] ?? 0;
}

export function nextMode(m: SeriesMode, step = 1): SeriesMode {
  const i = SERIES_MODES.indexOf(m);
  return SERIES_MODES[(i + step + SERIES_MODES.length) % SERIES_MODES.length];
}

/** One racer's result in a finished race. `place` is 1-based and unique. */
export interface Placing {
  slot: number;
  place: number;
  /** True for people (phone / keyboard / gamepad), false for bots: only humans may pick the next track. */
  human: boolean;
}

export interface StandingRow {
  slot: number;
  points: number;
  /** 1-based rank; always unique (ties are broken, see `standings`). */
  rank: number;
}

/** 'between' = results are showing, waiting for the next race; 'over' = series finished (podium). */
export type SeriesStage = 'racing' | 'between' | 'over';

export class Series {
  /** Track index of the current race (or the next one while 'between'). */
  trackIndex: number;
  /** How many races are finished. */
  racesDone = 0;
  stage: SeriesStage = 'racing';
  /** Places of the most recent race, best first. */
  lastPlacings: Placing[] = [];

  private readonly points = new Map<number, number>();
  /** slot -> how often they finished 1st, 2nd, 3rd... (the tie-break after points). */
  private readonly placeCounts = new Map<number, number[]>();
  private readonly lastPlace = new Map<number, number>();
  /** Karts in the most recent race (the points table depends on the size of the field). */
  private field = 0;

  constructor(
    readonly mode: SeriesMode,
    readonly trackCount: number,
    firstTrack = 0,
    /** Grand Prix: track indices in race order (default: every track). */
    private readonly order: readonly number[] = Array.from({ length: trackCount }, (_, i) => i),
  ) {
    // A Grand Prix starts at the first track of its cup; the others start where the menu owner chose.
    this.trackIndex = mode === 'gp' ? (order[0] ?? 0) : Math.max(0, Math.min(trackCount - 1, Math.floor(firstTrack) || 0));
  }

  /** Total races in a Grand Prix; null when the series has no fixed length. */
  get raceTotal(): number | null {
    return this.mode === 'gp' ? this.order.length : null;
  }

  /** Points are kept in Grand Prix, Loser picks and Vote (a single race or a Knockout has no standings). */
  get scoring(): boolean {
    return this.mode === 'gp' || isOpenEnded(this.mode);
  }

  /** Points a slot earned in the last race. */
  gainOf(slot: number): number {
    const p = this.lastPlacings.find((x) => x.slot === slot);
    return this.scoring && p ? pointsForPlace(p.place, this.field) : 0;
  }

  /** Record a finished race: award points, then decide what comes next. */
  recordRace(placings: Placing[]): void {
    this.lastPlacings = [...placings].sort((a, b) => a.place - b.place);
    this.field = placings.length;
    for (const p of this.lastPlacings) {
      this.lastPlace.set(p.slot, p.place);
      if (!this.scoring) continue;
      this.points.set(p.slot, (this.points.get(p.slot) ?? 0) + pointsForPlace(p.place, this.field));
      const counts = this.placeCounts.get(p.slot) ?? [];
      while (counts.length < p.place) counts.push(0);
      counts[p.place - 1]++;
      this.placeCounts.set(p.slot, counts);
    }
    this.racesDone++;
    this.stage = 'between';
    if (this.mode === 'gp') {
      if (this.racesDone >= this.order.length) this.stage = 'over';
      else this.trackIndex = this.order[this.racesDone];
    }
  }

  /**
   * Loser mode: who should pick right now. Normally the last-place human; if that player
   * has left (`isPresent` false), the next-worst human who is still here; if nobody from the
   * last race is here, the first present slot of `fallbackOrder`. null = nobody can pick.
   */
  currentPicker(isPresent: (slot: number) => boolean, fallbackOrder: number[] = []): number | null {
    if (this.mode !== 'loser' || this.stage !== 'between') return null;
    const byWorst = this.lastPlacings.filter((p) => p.human).reverse();
    for (const p of byWorst) if (isPresent(p.slot)) return p.slot;
    return fallbackOrder.find(isPresent) ?? null;
  }

  /** Loser mode: the picker chose the next track. Returns false (and changes nothing) for anyone else or a bad track. */
  pick(slot: number, track: unknown, isPresent: (slot: number) => boolean, fallbackOrder: number[] = []): boolean {
    const t = sanitizeTrackIndex(track, this.trackCount);
    if (t === null || this.stage !== 'between') return false;
    if (slot !== this.currentPicker(isPresent, fallbackOrder)) return false;
    this.trackIndex = t;
    this.stage = 'racing';
    return true;
  }

  /** Move on to the next race of a Grand Prix, or repeat the track in single mode. (Loser mode uses `pick`.) */
  advance(): boolean {
    if (this.stage !== 'between' || this.mode === 'loser') return false;
    this.stage = 'racing';
    return true;
  }

  /** End the series now (Loser picks: the menu owner chose STOP; also used to jump to the podium). */
  stop(): void {
    this.stage = 'over';
  }

  /** A player left for good: forget their points and results. */
  dropSlot(slot: number): void {
    this.points.delete(slot);
    this.placeCounts.delete(slot);
    this.lastPlace.delete(slot);
    this.lastPlacings = this.lastPlacings.filter((p) => p.slot !== slot);
  }

  /**
   * Ranking of `slots` (the players still in the game): most points first. Ties are broken by
   * more 1st places, then more 2nd places, ... then the better result in the last race,
   * then the lower slot number, so the order is always unique and repeatable.
   */
  standings(slots: number[]): StandingRow[] {
    const counts = (s: number) => this.placeCounts.get(s) ?? [];
    const sorted = [...slots].sort((a, b) => {
      const dp = (this.points.get(b) ?? 0) - (this.points.get(a) ?? 0);
      if (dp) return dp;
      const ca = counts(a);
      const cb = counts(b);
      for (let i = 0; i < Math.max(ca.length, cb.length); i++) {
        const d = (cb[i] ?? 0) - (ca[i] ?? 0);
        if (d) return d;
      }
      const dl = (this.lastPlace.get(a) ?? 99) - (this.lastPlace.get(b) ?? 99);
      return dl || a - b;
    });
    return sorted.map((slot, i) => ({ slot, points: this.points.get(slot) ?? 0, rank: i + 1 }));
  }
}

/**
 * Who owns the menu: the first connected human in slot order (P1, or the next player if P1 left).
 * `candidates` must be in slot order; bots never own it.
 */
export function menuOwner(candidates: { slot: number; human: boolean; connected: boolean }[]): number | null {
  return candidates.find((c) => c.human && c.connected)?.slot ?? null;
}

/**
 * "Has the menu owner made this round's choice yet?" The owner's phone shows a forced pop-up while this
 * is pending (see shared/forcedChoice.ts). It starts pending, becomes done when the owner finishes the
 * pop-up OR when the host keyboard / TV picks a mode or track, and is pending again every time we return
 * to the menu. It belongs to the round, not to a player: if the owner leaves, the next owner inherits it.
 */
export class MenuChoice {
  private _pending = true;
  get pending(): boolean {
    return this._pending;
  }
  /** Returns true if the value changed. */
  complete(): boolean {
    const was = this._pending;
    this._pending = false;
    return was;
  }
  reset(): boolean {
    const was = this._pending;
    this._pending = true;
    return !was;
  }
  /** Phones' READY flags must not start a race while someone is still choosing (the keyboard still can). */
  blocksAutoStart(ownerPresent: boolean): boolean {
    return this._pending && ownerPresent;
  }
}
