/**
 * Owns everything about "who is playing and what are they pressing":
 *  - the PlayerSlots (lobby state),
 *  - phone connections (handshake, input packets, pings, heartbeats, rejoin),
 *  - (dev only) the keyboard driver of the ?drive shortcut.
 *
 * The game simulation (later milestones) only calls `inputFor(slot)` once per
 * tick and always gets the *latest* input, whatever device it came from.
 */
import {
  NEUTRAL_INPUT,
  PROTOCOL_VERSION,
  decodeInput,
  isControllerMessage,
  parseSelect,
  type ControlInput,
  type ControllerToHost,
  type GamePhase,
  type HostToController,
} from '../shared/protocol';
import type { HostTransport, Link } from '../shared/net/transport';
import { isWatchMessage } from '../screen/messages';
import { botLoadoutFor } from '../sim/classes';
import { Signal } from '../shared/signal';
import { WinTally } from '../shared/wins';
import { winKey } from './postRace';
import { MAX_PLAYERS, PlayerSlots, type PlayerSlot } from './playerSlots';
import type { SelectionHub } from './selectionHub';
import { KEY_SCHEMES, KeyboardPlayerInput, KeyboardState } from './input/localInput';

/** A phone that hasn't sent anything for this long is considered gone. */
const HEARTBEAT_TIMEOUT_MS = 3000;
const PING_INTERVAL_MS = 1000;
/** Close links that never introduce themselves. */
const HELLO_TIMEOUT_MS = 5000;

export interface InputStats {
  /** Packets per second received (measured over the last second). */
  rateHz: number;
  /** Packets that never arrived (gaps in sequence numbers), total. */
  lost: number;
  /** Packets that arrived after a newer one and were ignored, total. */
  stale: number;
  lastSeq: number;
  /** performance.now() of the last input packet. */
  lastPacketAt: number;
}

interface PhoneSession {
  link: Link;
  clientId: string | null;
  slotIndex: number | null;
  latest: ControlInput;
  stats: InputStats;
  packetsThisSecond: number;
  lastHeardAt: number;
  rttMs: number | null;
  nextPingId: number;
}

export class PlayerManager {
  readonly slots = new PlayerSlots();
  /**
   * Race wins (crowns) of this room. One tally per room: it lives as long as this page (main.ts brings it back after a reload; a new
   * room code starts everyone at zero), and it counts every race in every mode, fill-in bots included.
   */
  readonly wins = new WinTally();
  /** Fires after every counted win (main.ts saves the tally then). */
  readonly onWin = new Signal<void>();
  /** Fires whenever lobby-visible state changes (joins, leaves, ready, names...). */
  readonly onLobbyChange = new Signal<void>();

  /** A link introduced itself as a REMOTE SCREEN: not a player, so it leaves our books (see src/screen/broadcaster.ts). */
  readonly onScreen = new Signal<Link>();

  private sessions = new Set<PhoneSession>();
  private sessionBySlot = new Map<number, PhoneSession>();
  private localInputs = new Map<number, ControlInput>();
  private keyboards: (KeyboardPlayerInput | null)[] = KEY_SCHEMES.map(() => null);

  constructor(
    transport: HostTransport,
    private readonly keys: KeyboardState,
  ) {
    transport.onLink.add((link) => this.acceptLink(link));
    setInterval(() => this.housekeeping(), 250);
  }

  // -------------------------------------------------------------------------
  // Queries used by the UI / simulation
  // -------------------------------------------------------------------------

  /** Latest controls for a slot. Disconnected players get neutral input (kart coasts). */
  inputFor(slotIndex: number): ControlInput {
    const slot = this.slots.slots[slotIndex];
    if (!slot || !slot.connected) return NEUTRAL_INPUT;
    if (slot.owner.kind === 'phone') return this.sessionBySlot.get(slotIndex)?.latest ?? NEUTRAL_INPUT;
    return this.localInputs.get(slotIndex) ?? NEUTRAL_INPUT;
  }

  /** Race wins of a racer: a player slot, a lobby bot, or a fill-in bot (slot 4 and up, no player entry). */
  winsOfSlot(slot: number): number {
    return this.wins.get(winKey(slot, this.slots.slots[slot]?.owner));
  }

  /** `slot` won a race: one more crown. (Call before the results are built, so they show the new count.) */
  recordWin(slot: number): void {
    this.wins.record(winKey(slot, this.slots.slots[slot]?.owner));
    this.onWin.emit();
    this.lobbyChanged(); // phones and the selection quadrants show the crown
  }

  phoneStats(slotIndex: number): { stats: InputStats; rttMs: number | null } | null {
    const s = this.sessionBySlot.get(slotIndex);
    return s ? { stats: s.stats, rttMs: s.rttMs } : null;
  }

  /** Send a reliable message to the phone in a slot (no-op for local players). */
  sendTo(slotIndex: number, msg: HostToController): void {
    this.sessionBySlot.get(slotIndex)?.link.sendEvent(msg);
  }

  broadcast(msg: HostToController): void {
    for (const s of this.sessionBySlot.values()) s.link.sendEvent(msg);
  }

  /** Track outline for the phones' minimaps; re-sent to phones that (re)join mid-race. */
  private trackMsg: HostToController | null = null;

  setTrackMessage(msg: HostToController | null): void {
    this.trackMsg = msg;
    if (msg) this.broadcast(msg);
  }

  /** Menu / series messages from phones (setup, pick, series). The sender's slot is attached; SeriesHost validates and decides. */
  readonly onMenuMessage = new Signal<{ slot: number; msg: ControllerToHost }>();

  /** Latest series state for phones, re-sent to phones that (re)join. */
  private seriesMsg: HostToController | null = null;

  setSeriesMessage(msg: HostToController): void {
    this.seriesMsg = msg;
    this.broadcast(msg);
  }

  // --- Level check: before every race each phone says which way is "straight ahead" -------------------
  private levelWaiting = new Set<number>();
  private paused = false;

  /** Ask every connected phone to hold level and tap OK. The game keeps the karts on the grid until levelPending() is empty. */
  startLevelCheck(): void {
    this.levelWaiting.clear();
    for (const p of this.slots.players) {
      if (p.owner.kind !== 'phone' || !p.connected) continue;
      this.levelWaiting.add(p.index);
      this.sendTo(p.index, { t: 'level', on: true });
    }
  }

  /** Names of the players who still have to tap OK. Nobody waits for a phone that lost its connection. */
  levelPending(): string[] {
    const names: string[] = [];
    for (const slot of this.levelWaiting) {
      const p = this.slots.slots[slot];
      if (p?.connected) names.push(p.name);
    }
    return names;
  }

  /** Stop asking (skipped on the laptop, took too long, or the race was left). Those phones keep the zero they had. */
  endLevelCheck(): void {
    for (const slot of this.levelWaiting) this.sendTo(slot, { t: 'level', on: false });
    this.levelWaiting.clear();
  }

  /** Tell the phones the race is paused / goes on (phones that join meanwhile are told too). */
  setPaused(on: boolean): void {
    this.paused = on;
    this.broadcast({ t: 'paused', on });
  }

  // --- Selection flow (name -> character -> kart -> ready) ---------------------------------------
  /** Where the TV display learns what everyone is picking. Set by main.ts; every change is published from lobbyChanged(). */
  hub: SelectionHub | null = null;
  /** What we last gave the hub per slot (as JSON), so unchanged players do not make the display redraw. */
  private published = new Map<number, string>();

  /**
   * Make the hub match the slots: add / update changed players, remove gone ones. The hub is filled in the lobby AND
   * on the results screen (after a race the quadrants come back, with who is ready); it is empty while a race runs.
   */
  private publishSelections(): void {
    const hub = this.hub;
    if (!hub) return;
    if (this.slots.phase !== 'lobby' && this.slots.phase !== 'results') {
      hub.clear();
      this.published.clear();
      return;
    }
    const present = new Set<number>();
    for (const p of this.slots.players) {
      present.add(p.index);
      const view = {
        slot: p.index,
        name: p.name,
        stage: p.stage,
        character: p.loadout.character,
        kart: p.loadout.kart,
        // Phones choose on their own screen; the dev keyboard driver / dev bots (always ready) are 'local'.
        input: p.owner.kind === 'phone' ? ('phone' as const) : ('local' as const),
        ready: p.ready,
        wins: this.winsOfSlot(p.index),
      };
      const key = JSON.stringify(view);
      if (this.published.get(p.index) === key) continue;
      this.published.set(p.index, key);
      hub.set(view);
    }
    for (const slot of [...this.published.keys()]) {
      if (present.has(slot)) continue;
      this.published.delete(slot);
      hub.remove(slot);
    }
  }

  /** Tell a phone its real stage, name and picks (its answer to a `select`, or a change the host made). */
  private sendSelectEcho(slotIndex: number): void {
    const p = this.slots.slots[slotIndex];
    if (p) this.sendTo(slotIndex, { t: 'select', stage: p.stage, name: p.name, loadout: { ...p.loadout } });
  }

  setPhase(phase: GamePhase): void {
    if (phase !== 'countdown') this.endLevelCheck(); // a phone that comes back mid-race is not stopped to level
    this.slots.phase = phase;
    if (phase === 'lobby') {
      this.slots.resetToLobby();
      this.trackMsg = null;
    }
    if (phase === 'countdown') this.slots.endResultsLock();
    // The race is starting: everyone on the grid is locked in (a force-started player was mid-flow). Phones follow.
    if (phase === 'countdown') {
      this.slots.lockInAll();
      for (const p of this.slots.players) this.sendSelectEcho(p.index);
    }
    // Results screen: "ready" now means "race again", so everyone starts un-ready (bots are always ready).
    // (The caller sets slots.postLock first when the results are look-only, see PlayerSlots.postLock.)
    if (phase === 'results') this.slots.beginResults(this.slots.postLock);
    this.readyBots();
    this.broadcast({ t: 'phase', phase });
    this.lobbyChanged();
  }

  /** A player was removed from their slot (kicked / left). */
  readonly onRemoved = new Signal<number>();

  /**
   * Remove a player (the X on the TV): the slot is freed, and a phone is told with `kicked` (it shows "Removed from
   * the game" and only comes back when its owner taps JOIN AGAIN) and then disconnected. The link is closed after a
   * short pause so the message gets through first; the session no longer has a slot, so nothing it sends counts.
   */
  kick(slotIndex: number): void {
    const s = this.sessionBySlot.get(slotIndex);
    this.sessionBySlot.delete(slotIndex);
    if (s) {
      s.slotIndex = null;
      s.clientId = null; // not a known player any more (the housekeeping timeout for strangers closes it too)
      s.link.sendEvent({ t: 'kicked' });
      setTimeout(() => s.link.close(), 500);
    }
    const slot = this.slots.slots[slotIndex];
    if (slot?.owner.kind === 'keyboard') this.keyboards[slot.owner.scheme] = null;
    this.slots.remove(slotIndex);
    this.localInputs.delete(slotIndex);
    this.onRemoved.emit(slotIndex);
    this.lobbyChanged();
  }

  isBot(slotIndex: number): boolean {
    return this.slots.slots[slotIndex]?.owner.kind === 'bot';
  }

  /** DEV ONLY (?drive=4): add a computer driver with its own split-screen view. Not reachable from the normal lobby; always ready. */
  addDevBot(): boolean {
    if (this.slots.phase !== 'lobby') return false;
    let id = 1;
    while (this.slots.find({ kind: 'bot', id })) id++;
    const r = this.slots.join({ kind: 'bot', id }, `Bot ${id}`, id + 3);
    if (!r.ok) return false;
    r.slot.loadout = botLoadoutFor(r.slot.index); // varied but fixed per slot
    r.slot.stage = 'ready';
    r.slot.ready = true;
    this.lobbyChanged();
    return true;
  }

  private readyBots(): void {
    for (const p of this.slots.players) if (p.owner.kind === 'bot') p.ready = true;
  }

  /** Attach keyboard controls for a scheme (used by the ?drive dev shortcut). */
  addKeyboardInput(scheme: number): void {
    this.keyboards[scheme] = new KeyboardPlayerInput(this.keys, KEY_SCHEMES[scheme]);
  }

  // -------------------------------------------------------------------------
  // Dev keyboard driver (?drive). Call once per rendered frame.
  // -------------------------------------------------------------------------

  updateLocal(dtSec: number): void {
    this.keys.consumePressed(); // (keeps the key-press queue from growing)
    for (const slot of this.slots.players) {
      if (slot.owner.kind !== 'keyboard') continue;
      const input = this.keyboards[slot.owner.scheme]?.update(dtSec);
      if (input) this.localInputs.set(slot.index, input);
    }
  }

  // -------------------------------------------------------------------------
  // Phones
  // -------------------------------------------------------------------------

  private acceptLink(link: Link): void {
    const now = performance.now();
    const session: PhoneSession = {
      link,
      clientId: null,
      slotIndex: null,
      latest: { ...NEUTRAL_INPUT },
      stats: { rateHz: 0, lost: 0, stale: 0, lastSeq: -1, lastPacketAt: 0 },
      packetsThisSecond: 0,
      lastHeardAt: now,
      rttMs: null,
      nextPingId: 1,
    };
    this.sessions.add(session);

    const unsubscribe = link.onEvent.add((msg) => {
      session.lastHeardAt = performance.now();
      if (!session.clientId && isWatchMessage(msg)) {
        unsubscribe();
        this.sessions.delete(session); // no heartbeat, no slot, no lobby entry
        this.onScreen.emit(link);
        return;
      }
      if (isControllerMessage(msg)) this.handleMessage(session, msg);
    });
    link.onInput.add((data) => {
      session.lastHeardAt = performance.now();
      this.handleInput(session, data);
    });
    link.onClose.add(() => this.handleClose(session));
  }

  private handleMessage(session: PhoneSession, msg: ControllerToHost): void {
    switch (msg.t) {
      case 'hello': {
        if (msg.v !== PROTOCOL_VERSION) {
          session.link.sendEvent({ t: 'reject', reason: 'version' });
          return;
        }
        if (typeof msg.clientId !== 'string' || !msg.clientId) return;
        const result = this.slots.join({ kind: 'phone', clientId: msg.clientId }, msg.name, msg.color, msg.loadout);
        if (!result.ok) {
          session.link.sendEvent({ t: 'reject', reason: result.reason });
          setTimeout(() => session.link.close(), 500);
          return;
        }
        const slot = result.slot;
        // Same phone reconnected while the old link hadn't timed out yet: drop the old one.
        const old = this.sessionBySlot.get(slot.index);
        if (old && old !== session) {
          old.slotIndex = null;
          old.link.close();
        }
        session.clientId = msg.clientId;
        session.slotIndex = slot.index;
        this.sessionBySlot.set(slot.index, session);
        if (!result.rejoined) this.slots.setProfile(slot.index, msg.name, msg.color, msg.loadout);
        session.link.sendEvent(this.welcomeFor(slot));
        if (this.trackMsg && this.slots.phase !== 'lobby') session.link.sendEvent(this.trackMsg);
        if (this.seriesMsg) session.link.sendEvent(this.seriesMsg);
        if (this.levelWaiting.has(slot.index)) session.link.sendEvent({ t: 'level', on: true });
        if (this.paused) session.link.sendEvent({ t: 'paused', on: true });
        this.lobbyChanged();
        return;
      }
      case 'profile':
        // Name (and the unused colour) only: character and kart now travel in `select`, so a profile can't skip the flow.
        if (session.slotIndex === null) return;
        this.slots.setProfile(session.slotIndex, msg.name, msg.color);
        this.sendTo(session.slotIndex, this.welcomeFor(this.slots.slots[session.slotIndex]!));
        this.lobbyChanged();
        return;
      case 'ready': {
        // Lobby: being ready is the READY step of the flow (`select`), not a flag. Results: "race again", only for players who are at READY.
        if (session.slotIndex === null) return;
        if (this.slots.setPostReady(session.slotIndex, !!msg.ready)) this.lobbyChanged();
        return;
      }
      case 'select': {
        if (session.slotIndex === null) return;
        const req = parseSelect(msg); // untrusted: bad stage, indices, or names are refused
        if (!req) return;
        const changed = this.slots.select(session.slotIndex, req);
        this.sendSelectEcho(session.slotIndex); // always: a refused step snaps the phone back to the real state
        if (changed) this.lobbyChanged();
        return;
      }
      case 'level':
        if (session.slotIndex !== null) this.levelWaiting.delete(session.slotIndex);
        return;
      case 'setup':
      case 'pick':
      case 'series':
        // Only phones that already joined can send these; SeriesHost checks the sender's role and the values.
        if (session.slotIndex !== null) this.onMenuMessage.emit({ slot: session.slotIndex, msg });
        return;
      case 'ping':
        session.link.sendEvent({ t: 'pong', id: msg.id, sentAt: msg.sentAt });
        return;
      case 'pong': {
        const rtt = performance.now() - msg.sentAt;
        if (rtt >= 0 && rtt < 10000) {
          // Exponential moving average so the readout doesn't flicker.
          session.rttMs = session.rttMs === null ? rtt : session.rttMs * 0.7 + rtt * 0.3;
        }
        return;
      }
    }
  }

  private handleInput(session: PhoneSession, data: ArrayBuffer): void {
    if (session.slotIndex === null) return;
    const pkt = decodeInput(data);
    if (!pkt) return;
    const st = session.stats;
    if (pkt.seq <= st.lastSeq) {
      st.stale++; // arrived late; we already have something newer
      return;
    }
    if (st.lastSeq >= 0) st.lost += pkt.seq - st.lastSeq - 1;
    st.lastSeq = pkt.seq;
    st.lastPacketAt = performance.now();
    session.packetsThisSecond++;
    session.latest = { steer: pkt.steer, buttons: pkt.buttons };
  }

  private handleClose(session: PhoneSession): void {
    this.sessions.delete(session);
    const idx = session.slotIndex;
    if (idx === null || this.sessionBySlot.get(idx) !== session) return;
    this.sessionBySlot.delete(idx);
    this.slots.markDisconnected(idx);
    this.lobbyChanged();
  }

  private welcomeFor(slot: PlayerSlot): HostToController {
    return { t: 'welcome', slot: slot.index, name: slot.name, color: slot.color, ready: slot.ready, phase: this.slots.phase, loadout: { ...slot.loadout }, stage: slot.stage };
  }

  private lastSecond = performance.now();
  private lastPing = 0;

  private housekeeping(): void {
    const now = performance.now();
    for (const s of [...this.sessions]) {
      const limit = s.clientId ? HEARTBEAT_TIMEOUT_MS : HELLO_TIMEOUT_MS;
      if (now - s.lastHeardAt > limit) s.link.close(); // -> handleClose
    }
    if (now - this.lastSecond >= 1000) {
      const secs = (now - this.lastSecond) / 1000;
      for (const s of this.sessions) {
        s.stats.rateHz = s.packetsThisSecond / secs;
        s.packetsThisSecond = 0;
      }
      this.lastSecond = now;
    }
    if (now - this.lastPing >= PING_INTERVAL_MS) {
      this.lastPing = now;
      for (const s of this.sessionBySlot.values()) s.link.sendEvent({ t: 'ping', id: s.nextPingId++, sentAt: now });
    }
  }

  private lobbyChanged(): void {
    this.publishSelections();
    this.broadcast({ t: 'lobby', players: this.slots.lobbyInfo((p) => this.winsOfSlot(p.index)) });
    this.onLobbyChange.emit();
  }
}

export { MAX_PLAYERS };
