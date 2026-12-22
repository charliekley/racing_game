/**
 * "Vote" mode: before every next race three tracks are offered and everybody votes on their phone. The winner is
 * DRAWN from the votes: a track with two of four votes wins half of the time, so nobody is outvoted all evening.
 * Pure logic, no DOM.
 */
type Random = () => number;

export const VOTE_OPTIONS = 3;

export class TrackVote {
  /** The offered tracks (indices into the track list). */
  readonly options: readonly number[];
  /** slot -> the track they voted for. */
  readonly votes = new Map<number, number>();

  /** `played`: tracks of this series so far, oldest first. The ones not driven yet are offered first, the last one never. */
  constructor(trackCount: number, played: readonly number[], private readonly random: Random = Math.random) {
    const last = played[played.length - 1];
    const pool = Array.from({ length: trackCount }, (_, i) => i).filter((i) => i !== last);
    const order = new Map(pool.map((i) => [i, (played.includes(i) ? 1 : 0) + random()]));
    this.options = pool.sort((a, b) => order.get(a)! - order.get(b)!).slice(0, VOTE_OPTIONS).sort((a, b) => a - b);
  }

  /** Count a vote. One each; false if it was not accepted. */
  vote(slot: number, track: number): boolean {
    if (this.votes.has(slot) || !this.options.includes(track)) return false;
    this.votes.set(slot, track);
    return true;
  }

  /** Has everybody in `slots` voted? */
  complete(slots: readonly number[]): boolean {
    return slots.every((s) => this.votes.has(s));
  }

  /** Draw the winner (from all options if nobody voted). */
  draw(): number {
    const pot = this.votes.size ? [...this.votes.values()] : this.options;
    return pot[Math.min(pot.length - 1, Math.floor(this.random() * pot.length))];
  }
}
