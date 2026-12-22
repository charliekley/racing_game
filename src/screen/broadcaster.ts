/**
 * Host side of the remote screens: hands every connected screen the race, about 30 snapshots a second.
 *
 * Remote screens are not players. PlayerManager recognises a link that starts with `watch` instead of `hello`, takes
 * it off its own books and gives it to us (`players.onScreen`); from then on it has no slot, is in no lobby list and
 * nobody waits for it. With no screen connected every method here returns at once.
 *
 * One snapshot is encoded once and the same bytes go to every screen.
 */
import { encodeSnapshot } from '../shared/net/snapshot';
import type { Link } from '../shared/net/transport';
import type { World, WorldEvent } from '../sim/world';
import type { RaceTap } from '../host/game';
import type { PlayerManager } from '../host/playerManager';
import type { ResultRow, ResultsExtras } from '../host/resultsView';
import { captureSnapshot } from './capture';
import { packEvents, SCREEN_VERSION, type HostToScreen, type RaceSetup } from './messages';

/** More than one per player makes no sense, and every screen costs upload. */
const MAX_SCREENS = 4;
/** Simulation steps between two snapshots: 60 / 2 = 30 per second. */
const TICKS_PER_SNAPSHOT = 2;
/** Never let a moving race go longer than this without a snapshot. */
const SLOW_MS = 40;
/** While the karts stand still (flyover, pause) one snapshot per this many ms is enough. */
const IDLE_MS = 200;
const PING_MS = 1000;
const TIMEOUT_MS = 5000;

interface Screen {
  link: Link;
  lastHeard: number;
}

export class ScreenHost implements RaceTap {
  private readonly screens = new Set<Screen>();
  private world: World | null = null;
  private setup: RaceSetup | null = null;
  private results: HostToScreen | null = null;
  private paused = false;
  private seq = 0;
  private lastTick = -1;
  private lastSentAt = 0;
  private lastPing = 0;
  private state = { tick: 0, rate: 0, intro: false, hold: true };
  /** Slipstream charge per slot, noted from the `slipCharge` events (one per tick, so they are not sent themselves). */
  private readonly slip = new Map<number, { charge: number; tick: number }>();
  /** For measuring: bytes and time spent on snapshots and events. */
  readonly stats = { snapshots: 0, snapshotBytes: 0, maxBytes: 0, ms: 0, eventBytes: 0, eventMessages: 0 };

  constructor(private readonly players: PlayerManager) {
    players.onScreen.add((link) => this.accept(link));
    players.onLobbyChange.add(() => this.lobbyChanged());
    setInterval(() => this.housekeeping(), 100);
  }

  /** How many screens are watching. */
  get count(): number {
    return this.screens.size;
  }

  private accept(link: Link): void {
    if (this.screens.size >= MAX_SCREENS) {
      link.sendEvent({ t: 'reject', reason: 'full' } satisfies HostToScreen);
      setTimeout(() => link.close(), 500);
      return;
    }
    const s: Screen = { link, lastHeard: performance.now() };
    this.screens.add(s);
    link.onEvent.add(() => (s.lastHeard = performance.now())); // (a screen has nothing else to tell us)
    link.onClose.add(() => this.screens.delete(s));
    const send = (m: HostToScreen | null) => m && link.sendEvent(m);
    send({ t: 'welcome', v: SCREEN_VERSION });
    send(this.playersMessage());
    if (this.setup) send({ t: 'race', ...this.setup });
    if (this.paused) send({ t: 'paused', on: true });
    send(this.results);
    this.lastSentAt = 0; // a snapshot right away
  }

  private broadcast(m: HostToScreen): void {
    for (const s of this.screens) s.link.sendEvent(m);
  }

  private playersMessage(): HostToScreen {
    const list = this.players.slots.players.filter((p) => p.owner.kind !== 'bot').map((p) => ({ slot: p.index, name: p.name, color: p.color }));
    return { t: 'players', phase: this.players.slots.phase, list };
  }

  private lastPlayers = '';
  private lobbyChanged(): void {
    if (this.players.slots.phase === 'lobby') {
      this.setup = null;
      this.world = null;
      this.results = null;
    }
    const m = this.playersMessage();
    const key = JSON.stringify(m);
    if (key === this.lastPlayers) return; // (somebody browsing karts is not news for a screen)
    this.lastPlayers = key;
    this.broadcast(m);
  }

  setPaused(on: boolean): void {
    this.paused = on;
    this.broadcast({ t: 'paused', on });
    this.lastSentAt = 0; // everybody freezes on the same picture
  }

  private housekeeping(): void {
    if (this.screens.size === 0) return;
    const now = performance.now();
    for (const s of [...this.screens]) if (now - s.lastHeard > TIMEOUT_MS) s.link.close();
    if (now - this.lastPing > PING_MS) {
      this.lastPing = now;
      this.broadcast({ t: 'ping', id: 0, sentAt: now });
    }
    // Nothing went out for a while (paused, or the results cover the race): keep the screens supplied, so one that
    // joins now, or lost the last packet, still gets the picture.
    if (this.world && now - this.lastSentAt > IDLE_MS) {
      if (now - this.frameAt > IDLE_MS) this.state.rate = 0; // the game is not running at all
      this.send(now);
    }
  }

  // --- RaceTap: called by Game ------------------------------------------------------------------------------

  raceStarted(world: World, info: Omit<RaceSetup, 'id'>): void {
    this.world = world;
    this.setup = { id: Math.floor(Math.random() * 65536), ...info };
    this.results = null;
    this.lastTick = -1;
    this.lastSentAt = 0;
    this.slip.clear();
    this.state = { tick: 0, rate: 0, intro: false, hold: true };
    this.broadcast({ t: 'race', ...this.setup });
  }

  events(tick: number, events: readonly WorldEvent[]): void {
    if (this.screens.size === 0 || !this.setup || events.length === 0) return;
    for (const e of events) if (e.kind === 'slipCharge') this.slip.set(e.slot, { charge: e.progress, tick });
    const list = packEvents(events);
    if (list.length === 0) return;
    const m: HostToScreen = { t: 'ev', id: this.setup.id, tick, list };
    this.stats.eventMessages++;
    if (import.meta.env.DEV) this.stats.eventBytes += JSON.stringify(m).length;
    this.broadcast(m);
  }

  private frameAt = 0;
  frame(state: { tick: number; rate: number; intro: boolean; hold: boolean }): void {
    if (this.screens.size === 0) return;
    const now = performance.now();
    this.frameAt = now;
    this.state = state;
    const steps = state.tick - this.lastTick;
    // (The second rule matters in slow motion, when two steps take a tenth of a second.)
    if (steps >= TICKS_PER_SNAPSHOT || (steps > 0 && now - this.lastSentAt > SLOW_MS) || now - this.lastSentAt > IDLE_MS) this.send(now);
  }

  raceResults(rows: readonly ResultRow[], extras: ResultsExtras | undefined): void {
    this.results = {
      t: 'results',
      heading: extras?.heading ?? '',
      rows: rows.map((r) => ({ place: r.place, name: r.name, color: r.color, time: r.time, best: r.best, gain: extras?.gain.get(r.slot ?? -1) ?? null })),
      standings: extras?.standings.map((s) => ({ name: s.name, color: s.color, points: s.points })) ?? [],
    };
    this.broadcast(this.results);
  }

  private send(now: number): void {
    if (!this.world || !this.setup) return;
    const { tick } = this.state;
    const slots = this.players.slots.slots;
    const snap = captureSnapshot(this.world, {
      ...this.state,
      raceId: this.setup.id,
      seq: ++this.seq,
      connected: (slot) => slots[slot]?.connected ?? true,
      slip: (slot) => {
        const s = this.slip.get(slot);
        return s && tick - s.tick <= TICKS_PER_SNAPSHOT + 1 ? s.charge : 0;
      },
    });
    if (!snap) return;
    const bytes = encodeSnapshot(snap);
    for (const s of this.screens) s.link.sendInput(bytes);
    this.lastTick = tick;
    this.lastSentAt = now;
    this.stats.snapshots++;
    this.stats.snapshotBytes += bytes.byteLength;
    this.stats.maxBytes = Math.max(this.stats.maxBytes, bytes.byteLength);
    this.stats.ms += performance.now() - now;
  }
}
