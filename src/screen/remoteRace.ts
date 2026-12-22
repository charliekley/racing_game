/**
 * The race as a remote screen sees it: receives snapshots and events, and feeds them to the ordinary `Game`
 * (src/host/game.ts) in place of the simulation. Game asks once per frame ("RaceFeed") and gets its World filled in
 * plus the events that have become due.
 */
import type { SnapKart, Snapshot } from '../shared/net/snapshot';
import type { World, WorldEvent } from '../sim/world';
import type { RaceFeed } from '../host/game';
import type { BotEntry } from '../host/raceSettings';
import type { PlayerSlots } from '../host/playerSlots';
import { applySample, prepareWorld } from './capture';
import type { RaceSetup } from './messages';
import { Playback } from './playback';

/** Events that arrive later than this (ticks) are no longer worth a bang, except the ones below. */
const TOO_LATE = 90;
const ALWAYS: ReadonlySet<WorldEvent['kind']> = new Set(['lap', 'finish', 'done', 'knockout'] as const);

export class RemoteRace implements RaceFeed {
  readonly slots: number[];
  readonly laps: number;
  readonly roster: ReadonlyMap<number, BotEntry>;
  readonly playback = new Playback<Snapshot>();
  intro = false;
  hold = true;
  /** The host paused: show the newest moment and stand still. */
  paused = false;
  /** A snapshot arrived since the last `advance` (the page redraws a paused race only then). */
  fresh = false;
  private queue: { tick: number; list: WorldEvent[] }[] = [];
  private readonly drafting = new Set<number>();

  constructor(
    readonly setup: RaceSetup,
    /** The player list Game reads; the feed keeps "is their phone connected" up to date in it. */
    private readonly players: PlayerSlots,
  ) {
    this.slots = setup.racers.map((r) => r.slot);
    this.laps = setup.laps;
    this.roster = new Map(setup.racers.map((r) => [r.slot, { name: r.name, loadout: r.loadout, rating: 0.5 }]));
  }

  /** True once there is something to draw. */
  get ready(): boolean {
    return this.playback.newest !== null;
  }

  /** Seconds between the picture and the newest snapshot. */
  get behind(): number {
    const p = this.playback;
    return p.newest && !Number.isNaN(p.now) ? Math.min(0.5, Math.max(0, (p.newest.tick - p.now) / 60)) : 0;
  }

  snapshot(s: Snapshot): void {
    if (s.raceId === this.setup.id && this.playback.push(s)) this.fresh = true;
  }

  events(tick: number, list: WorldEvent[]): void {
    this.queue.push({ tick, list });
    if (this.queue.length > 400) this.queue.shift();
  }

  /** The link was lost and is back: whatever was buffered is history. */
  reconnected(): void {
    this.playback.reset();
    this.queue = [];
  }

  prepare(world: World): void {
    prepareWorld(world);
  }

  advance(world: World, dt: number): WorldEvent[] {
    this.fresh = false;
    const s = this.paused ? this.playback.toNewest() : this.playback.advance(dt);
    if (!s) return [];
    applySample(world, s);
    const now = s.u >= 1 ? s.b : s.a;
    this.intro = now.intro;
    this.hold = now.hold;
    for (const k of now.karts) {
      const p = this.players.slots[k.slot];
      if (p) p.connected = k.connected;
    }
    const due = this.dueEvents(world);
    this.addDrafting(now.karts, due);
    return due;
  }

  /** Events whose tick the picture has reached. Indices and slots are checked against THIS race: Game looks them up. */
  private dueEvents(world: World): WorldEvent[] {
    const play = this.playback.now;
    const due: WorldEvent[] = [];
    while (this.queue.length > 0 && this.queue[0].tick <= play) {
      const { tick, list } = this.queue.shift()!;
      for (const e of list) {
        if (play - tick > TOO_LATE && !ALWAYS.has(e.kind)) continue;
        if ('slot' in e && !world.karts.has(e.slot)) continue;
        if ('hazard' in e && !world.hazards?.list[e.hazard]) continue;
        if ('cannon' in e && !world.track?.cannons[e.cannon]) continue;
        due.push(e);
      }
    }
    return due;
  }

  /** Slipstream wind: the host's one-per-tick events are rebuilt from the charge in the snapshot. */
  private addDrafting(karts: readonly SnapKart[], due: WorldEvent[]): void {
    for (const k of karts) {
      if (k.slip <= 0) {
        this.drafting.delete(k.slot);
        continue;
      }
      // (the sound engine plays "slipstream begins" on the first, tiny progress value)
      due.push({ kind: 'slipCharge', slot: k.slot, progress: this.drafting.has(k.slot) ? Math.max(0.02, k.slip) : 0.01 });
      this.drafting.add(k.slot);
    }
  }
}
