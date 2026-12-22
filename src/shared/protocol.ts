/**
 * Wire protocol between the phone controllers and the host (TV).
 *
 * Two channels per phone:
 *  - "events": reliable + ordered, JSON messages (join, ready, item state, pings...).
 *    Think of it like TCP: every message arrives, in order.
 *  - "input": unreliable + unordered, tiny binary packets sent ~60x/second.
 *    Think of it like UDP: a late packet is useless (a newer one is already on
 *    the way), so we never wait for retransmissions. The host just keeps the
 *    packet with the highest sequence number.
 */

import { sanitizeCup } from './cups';
import { CHARACTERS, KART_BODIES, sanitizeLoadout, type Loadout } from './characters';
import { FIRST_FILL_BOT_SLOT } from './colors';
import { isSelectStage, type SelectStage } from './selectStage';
import type { MapData } from './mapDraw';

/** Bump when the message format changes incompatibly. */
export const PROTOCOL_VERSION = 1;

/** Button bitmask. Several buttons can be held at once: mask = GAS | DRIFT. */
export const Buttons = {
  GAS: 1 << 0,
  BRAKE: 1 << 1,
  DRIFT: 1 << 2,
  ITEM: 1 << 3,
  /** Pulsed for a few frames when the phone detects a flick/shake. */
  TRICK: 1 << 4,
  /**
   * Sent together with ITEM while the player swipes DOWN on the ITEM button: "use the item BACKWARD"
   * (a backward Ricochet; Peels and Decoys drop behind anyway). Holding BRAKE while using ITEM means the same.
   */
  BACK: 1 << 5,
} as const;
export type ButtonName = keyof typeof Buttons;
export const BUTTON_NAMES = Object.keys(Buttons) as ButtonName[];

/** One sample of a player's controls. steer: -1 (full left) .. +1 (full right). */
export interface ControlInput {
  steer: number;
  buttons: number;
}

export const NEUTRAL_INPUT: Readonly<ControlInput> = Object.freeze({ steer: 0, buttons: 0 });

export interface InputPacket extends ControlInput {
  /** Increments every packet; lets the host discard stale/out-of-order packets. */
  seq: number;
}

/**
 * Binary layout of an input packet (8 bytes, little-endian):
 *   [0..3] uint32 seq
 *   [4..5] int16  steer * 32767
 *   [6..7] uint16 buttons
 */
export const INPUT_PACKET_BYTES = 8;

export function encodeInput(p: InputPacket): ArrayBuffer {
  const buf = new ArrayBuffer(INPUT_PACKET_BYTES);
  const v = new DataView(buf);
  v.setUint32(0, p.seq >>> 0, true);
  const s = Math.max(-1, Math.min(1, Number.isFinite(p.steer) ? p.steer : 0));
  v.setInt16(4, Math.round(s * 32767), true);
  v.setUint16(6, p.buttons & 0xffff, true);
  return buf;
}

/** Returns null for anything that isn't a well-formed input packet. */
export function decodeInput(data: unknown): InputPacket | null {
  let view: DataView;
  if (data instanceof ArrayBuffer) view = new DataView(data);
  else if (ArrayBuffer.isView(data)) view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  else return null;
  if (view.byteLength < INPUT_PACKET_BYTES) return null;
  return {
    seq: view.getUint32(0, true),
    steer: view.getInt16(4, true) / 32767,
    buttons: view.getUint16(6, true),
  };
}

// ---------------------------------------------------------------------------
// Reliable "events" channel messages (JSON). `t` is the message type tag.
// ---------------------------------------------------------------------------

export type GamePhase = 'lobby' | 'countdown' | 'race' | 'results';

/** What the phone should show in its big item window. */
export type ItemDisplay =
  | { kind: 'none' }
  | { kind: 'roulette' }
  | { kind: 'item'; id: string; count: number };

export interface LobbyPlayerInfo {
  slot: number;
  name: string;
  color: number;
  connected: boolean;
  ready: boolean;
  /** Character + kart body (indices, see shared/characters.ts). Optional so older hosts still work; always run it through sanitizeLoadout. */
  loadout?: Loadout;
  /** Where this player is in the name -> character -> kart -> ready flow. Optional so older hosts still work. */
  stage?: SelectStage;
  /** Race wins this session (crown count, shared/wins.ts). Optional so older hosts still work; run it through sanitizeWins. */
  wins?: number;
}

// --- Race modes (see src/host/series.ts) ---------------------------------------

export type SeriesMode = 'single' | 'gp' | 'loser' | 'vote' | 'time' | 'knockout';
/** Modes that go on race after race until the menu owner presses Stop. */
export const isOpenEnded = (m: SeriesMode): boolean => m === 'loser' || m === 'vote';
/**
 * The modes players can choose (TV chips, the phone's mode menu, saved settings). Knockout is not offered any more:
 * its rules still exist in src/sim/knockout.ts and the dev URL ?mode=knockout can start it (see main.ts).
 */
export const SERIES_MODES: readonly SeriesMode[] = ['single', 'gp', 'loser', 'vote', 'time'];

/** Phone input is untrusted: only the words in SERIES_MODES are modes (so an old saved 'knockout' falls back to the default). */
export function sanitizeMode(x: unknown): SeriesMode | null {
  return typeof x === 'string' && (SERIES_MODES as readonly string[]).includes(x) ? (x as SeriesMode) : null;
}

/** Every mode the host may *report* to a phone: the offered ones plus the hidden dev-only Knockout. */
function isKnownMode(x: unknown): x is SeriesMode {
  return x === 'knockout' || sanitizeMode(x) !== null;
}

/** A valid index into a list of `count` tracks, or null (rejects NaN, fractions, strings, out of range). */
export function sanitizeTrackIndex(x: unknown, count: number): number | null {
  return typeof x === 'number' && Number.isInteger(x) && x >= 0 && x < count ? x : null;
}

/** What a series message says the game is doing: the menu (lobby), racing, between races, or finished. */
export type SeriesStage = 'menu' | 'racing' | 'between' | 'over';
export const SERIES_STAGES: readonly SeriesStage[] = ['menu', 'racing', 'between', 'over'];

/** Menu + series state for phones. Sent to everybody whenever it changes. */
export interface SeriesInfo {
  mode: SeriesMode;
  /** Selected track (menu) or the current / next track (series), an index into the track list. */
  track: number;
  stage: SeriesStage;
  /** Slot that owns the menu (P1, or the next player if P1 left); null if nobody can. */
  owner: number | null;
  /** Loser picks, stage 'between': the slot that must choose the next track. */
  picker: number | null;
  racesDone: number;
  /** Grand Prix length, or null. */
  raceTotal: number | null;
  /**
   * Ranked standings, flat [slot, points, slot, points, ...]; empty in single races. Besides the 4 player
   * slots it lists the fill-in bots (slot 4 and up, see FIRST_FILL_BOT_SLOT), so up to 12 racers = 24 numbers.
   */
  standings: number[];
  /** Race wins (crowns, shared/wins.ts) of the fill-in bots only, flat [slot, wins, ...] (players' wins travel in the lobby list). Optional. */
  wins?: number[];
  /**
   * Names of the fill-in bots in the standings (they are named after their character, e.g. "Pip", "Rex 2").
   * Only slots from FIRST_FILL_BOT_SLOT up; optional (phones fall back to "Bot n"). Run through parseSeriesInfo.
   */
  bots?: BotName[];
  /** Loser picks, stage 'between': the picker has chosen (`track` is now the next race's track); the race starts when everyone is ready. Optional. */
  picked?: boolean;
  /**
   * Stage 'menu' only: nobody has made this round's mode / track choice yet, so the owner's phone shows
   * its forced pop-up (see src/shared/forcedChoice.ts). Optional: hosts from before the pop-up leave it out (= false).
   */
  pending?: boolean;
  /** The chosen Grand Prix cup (index into CUPS, shared/cups.ts). Optional. */
  cup?: number;
  /** Sip Kart house rule on: the Cheers item is in the boxes. Optional (= off). */
  sip?: boolean;
  /** Mirror: every track is shown (and steered) with left and right swapped. Optional (= off). */
  mirror?: boolean;
  /** Vote mode, stage 'between': the offered tracks, and the slots that have voted. Optional. */
  vote?: { options: number[]; voted: number[] };
}

/** One track card for the phone menu. `img` is a small PNG data URL drawn by the host. */
export interface TrackCard {
  name: string;
  laps: number;
  /** Lap length in km. */
  km: number;
  img: string;
}

const IMG_URL = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;
const MAX_IMG_CHARS = 60000;
/** Upper bound on the track list the protocol will carry (the phone does not know the real count, the host checks that). */
export const MAX_TRACKS = 16;

/** Keep only well-formed cards (the phone puts `img` into an <img src>, so the format is checked strictly). */
export function parseTrackCards(list: unknown): TrackCard[] | null {
  if (!Array.isArray(list) || list.length === 0 || list.length > MAX_TRACKS) return null;
  const out: TrackCard[] = [];
  for (const c of list) {
    if (typeof c !== 'object' || c === null) return null;
    const { name, laps, km, img } = c as Record<string, unknown>;
    if (typeof name !== 'string' || typeof laps !== 'number' || typeof km !== 'number') return null;
    if (typeof img !== 'string' || img.length > MAX_IMG_CHARS || !IMG_URL.test(img)) return null;
    out.push({ name: name.slice(0, 24), laps: Math.max(0, Math.min(99, Math.round(laps))), km: Math.max(0, Math.min(99, km)), img });
  }
  return out;
}

/** The most racers a race can have (12 karts: 4 people + fill-in bots). Standings carry two numbers per racer. */
export const MAX_RACERS_ON_WIRE = 12;

/** Validate a flat [slot, value, slot, value, ...] list from the host: whole slot numbers (0..31), finite non-negative values, at most 12 pairs. Returns a clean copy or null. */
export function parseSlotPairs(x: unknown): number[] | null {
  if (!Array.isArray(x) || x.length > MAX_RACERS_ON_WIRE * 2 || x.length % 2 !== 0) return null;
  const out: number[] = [];
  for (let i = 0; i < x.length; i += 2) {
    const slot = x[i];
    const v = x[i + 1];
    if (typeof slot !== 'number' || !Number.isInteger(slot) || slot < 0 || slot > 31) return null;
    if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 99999) return null;
    out.push(slot, v);
  }
  return out;
}

/** One fill-in bot's name for the phones' standings. */
export interface BotName {
  slot: number;
  name: string;
}

/** Fallback name when the host did not send one (older host): "Bot 1", "Bot 2"... */
export function fallbackBotName(slot: number): string {
  return `Bot ${slot - FIRST_FILL_BOT_SLOT + 1}`;
}

/** Validate a list of bot names from the host: at most 12 entries, slots from FIRST_FILL_BOT_SLOT to 31, names cleaned like player names. Null if malformed. */
export function parseBotNames(x: unknown): BotName[] | null {
  if (!Array.isArray(x) || x.length > MAX_RACERS_ON_WIRE) return null;
  const out: BotName[] = [];
  for (const e of x) {
    if (typeof e !== 'object' || e === null) return null;
    const { slot, name } = e as Record<string, unknown>;
    if (typeof slot !== 'number' || !Number.isInteger(slot) || slot < FIRST_FILL_BOT_SLOT || slot > 31) return null;
    if (typeof name !== 'string' || name.length > 40) return null;
    out.push({ slot, name: sanitizeName(name) });
  }
  return out;
}

/** Validate a SeriesInfo from the host (the phone shows it, so keep it strict). Returns a clean copy or null. */
export function parseSeriesInfo(m: unknown, trackCount: number): SeriesInfo | null {
  if (typeof m !== 'object' || m === null) return null;
  const o = m as Record<string, unknown>;
  const mode = isKnownMode(o.mode) ? o.mode : null;
  const track = sanitizeTrackIndex(o.track, trackCount);
  if (!mode || track === null) return null;
  if (typeof o.stage !== 'string' || !(SERIES_STAGES as readonly string[]).includes(o.stage)) return null;
  const slotOrNull = (x: unknown) => (x === null ? null : sanitizeTrackIndex(x, 4));
  const owner = slotOrNull(o.owner);
  const picker = slotOrNull(o.picker);
  if ((o.owner !== null && owner === null) || (o.picker !== null && picker === null)) return null;
  const flat = parseSlotPairs(o.standings);
  if (!flat) return null;
  let wins: number[] | undefined;
  if (o.wins !== undefined) {
    const w = parseSlotPairs(o.wins);
    if (!w) return null;
    wins = w;
  }
  let bots: BotName[] | undefined;
  if (o.bots !== undefined) {
    const b = parseBotNames(o.bots);
    if (!b) return null;
    bots = b;
  }
  if (o.picked !== undefined && typeof o.picked !== 'boolean') return null;
  const racesDone = typeof o.racesDone === 'number' && Number.isInteger(o.racesDone) ? o.racesDone : null;
  const raceTotal = o.raceTotal === null ? null : typeof o.raceTotal === 'number' && Number.isInteger(o.raceTotal) ? o.raceTotal : undefined;
  if (racesDone === null || raceTotal === undefined) return null;
  const v = o.vote as { options?: unknown; voted?: unknown } | null | undefined;
  const indices = (x: unknown, count: number): number[] | null => (Array.isArray(x) && x.length <= count && x.every((i) => sanitizeTrackIndex(i, count) !== null) ? (x as number[]) : null);
  const options = indices(v?.options, trackCount);
  const voted = indices(v?.voted, 4);
  const vote = options && voted ? { options, voted } : undefined;
  if (o.pending !== undefined && typeof o.pending !== 'boolean') return null;
  return { mode, track, stage: o.stage as SeriesStage, owner, picker, racesDone, raceTotal, standings: flat, ...(wins && wins.length ? { wins } : {}), ...(bots && bots.length ? { bots } : {}), ...(o.picked ? { picked: true } : {}), ...(o.pending ? { pending: true } : {}), ...(sanitizeCup(o.cup) !== null ? { cup: o.cup as number } : {}), ...(o.sip === true ? { sip: true } : {}), ...(o.mirror === true ? { mirror: true } : {}), ...(vote ? { vote } : {}) };
}

export type ControllerToHost =
  // `loadout` is optional so phones from before the class system still work (the host then picks the default).
  | { t: 'hello'; v: number; clientId: string; name: string; color: number; loadout?: Loadout }
  | { t: 'profile'; name: string; color: number; loadout?: Loadout }
  | { t: 'ready'; ready: boolean }
  /**
   * Pre-race flow: "I am at `stage`" plus the values that belong to it (name, the highlighted character, the highlighted kart).
   * Sent on every browse step and on Next / Confirm / Back. The host validates everything (see parseSelect) and answers with a `select` echo.
   */
  | { t: 'select'; stage: SelectStage; character?: number; kart?: number; name?: string }
  /** Menu owner only (lobby): choose the mode and/or the track. The host validates both fields. */
  /** `done: true` = the owner finished the forced pop-up (mode and, where it matters, track): the host then stops waiting for them. */
  | { t: 'setup'; mode?: SeriesMode; track?: number; cup?: number; sip?: boolean; mirror?: boolean; done?: boolean }
  /** Loser picks: the chosen player names the next track (ignored from anybody else). Vote: this player's vote. */
  | { t: 'pick'; track: number }
  /** Menu owner only: back to the menu after a race ('menu'), or finish a series now ('stop'). Anyone who may choose a track asks for the preview cards with 'cards'. */
  | { t: 'series'; act: 'menu' | 'stop' | 'cards' }
  /** "I am holding the phone level": this player tapped OK on the level check before a race. */
  | { t: 'level' }
  | { t: 'ping'; id: number; sentAt: number }
  | { t: 'pong'; id: number; sentAt: number };

export type HostToController =
  | { t: 'welcome'; slot: number; name: string; color: number; ready: boolean; phase: GamePhase; loadout?: Loadout; stage?: SelectStage }
  /** The host's answer to a `select`: the player's real stage, name and picks (the phone follows the stage; run it through parseSelectEcho). */
  | { t: 'select'; stage: SelectStage; name: string; loadout: Loadout }
  | { t: 'reject'; reason: 'full' | 'in-progress' | 'version' }
  /** The host removed this player (the X on the TV). The phone shows "Removed from the game" and must NOT reconnect by itself. */
  | { t: 'kicked' }
  | { t: 'lobby'; players: LobbyPlayerInfo[] }
  | { t: 'phase'; phase: GamePhase }
  | {
      t: 'status';
      /** 1-based race position, or null when not racing. */
      position: number | null;
      lap: number | null;
      totalLaps: number;
      item: ItemDisplay;
    }
  | { t: 'haptic'; pattern: number[] }
  /** Level check before a race: `on` = ask the player to hold the phone level and tap OK (answered with `level`), off = stop asking. */
  | { t: 'level'; on: boolean }
  /** The race was paused / resumed on the laptop. */
  | { t: 'paused'; on: boolean }
  /** Sip Kart: `by` used Cheers. Take a sip; the kart drives itself for `seconds`. */
  | { t: 'sip'; seconds: number; by: string }
  /**
   * Track outline for the phone's minimap: flat [x, z, x, z, …] along the centerline, road width `w` (m).
   * `map` (optional, so older hosts still work) is the full picture: roads with heights, bridges, cliffs,
   * cannons, gaps (see shared/mapDraw.ts). Phones fall back to `pts` when it is missing or malformed.
   */
  | { t: 'track'; pts: number[]; w: number; map?: MapData }
  /** Kart positions for the minimap: flat [slot, x, z, slot, x, z, …], sent ~8x/second. */
  | { t: 'map'; d: number[] }
  /** Mode, selected track, standings, who chooses (see SeriesInfo). Run it through parseSeriesInfo. */
  | ({ t: 'series' } & SeriesInfo)
  /** Track cards with preview images for the menu (only sent to the phone that owns / picks). One card per message, because the message channel caps a message at ~16 KB: `from` = index of the first card in `list`, `total` = number of tracks. Run `list` through parseTrackCards. */
  | { t: 'tracks'; from: number; total: number; list: TrackCard[] }
  /** Drift state for the DRIFT button glow: null = not drifting, 0 = charging, 1 = blue, 2 = orange. */
  | { t: 'drift'; tier: number | null }
  | { t: 'ping'; id: number; sentAt: number }
  | { t: 'pong'; id: number; sentAt: number };

const CONTROLLER_TYPES = new Set(['hello', 'profile', 'ready', 'select', 'setup', 'pick', 'series', 'level', 'ping', 'pong']);
const HOST_TYPES = new Set(['welcome', 'select', 'reject', 'kicked', 'lobby', 'phase', 'status', 'haptic', 'level', 'paused', 'sip', 'track', 'map', 'series', 'tracks', 'drift', 'ping', 'pong']);

/** Validate a phone's `setup` message. Bad fields are dropped; returns null if nothing valid is left. */
export function parseSetup(m: unknown, trackCount: number): { mode?: SeriesMode; track?: number; cup?: number; sip?: boolean; mirror?: boolean; done?: true } | null {
  if (typeof m !== 'object' || m === null) return null;
  const mode = sanitizeMode((m as { mode?: unknown }).mode);
  const track = sanitizeTrackIndex((m as { track?: unknown }).track, trackCount);
  const done = (m as { done?: unknown }).done === true;
  const cup = sanitizeCup((m as { cup?: unknown }).cup);
  const sip = (m as { sip?: unknown }).sip;
  const hasSip = typeof sip === 'boolean';
  const mirror = (m as { mirror?: unknown }).mirror;
  const hasMirror = typeof mirror === 'boolean';
  if (!mode && track === null && cup === null && !hasSip && !hasMirror && !done) return null;
  return { ...(mode ? { mode } : {}), ...(track !== null ? { track } : {}), ...(cup !== null ? { cup } : {}), ...(hasSip ? { sip } : {}), ...(hasMirror ? { mirror } : {}), ...(done ? { done: true as const } : {}) };
}

/** A phone's `select` message after validation. */
export interface SelectRequest {
  stage: SelectStage;
  character?: number;
  kart?: number;
  name?: string;
}

/** Longest raw name the host will look at (it is then trimmed to 12 characters); anything longer is a broken or hostile client. */
const MAX_RAW_NAME = 40;

/**
 * Validate a phone's `select` message strictly. Unknown stage, a character / kart that is not a whole number inside
 * its list, a name that is not a string or is absurdly long: the whole message is refused (null).
 */
export function parseSelect(m: unknown): SelectRequest | null {
  if (typeof m !== 'object' || m === null) return null;
  const o = m as Record<string, unknown>;
  if (!isSelectStage(o.stage)) return null;
  const out: SelectRequest = { stage: o.stage };
  if (o.character !== undefined) {
    const c = sanitizeTrackIndex(o.character, CHARACTERS.length);
    if (c === null) return null;
    out.character = c;
  }
  if (o.kart !== undefined) {
    const k = sanitizeTrackIndex(o.kart, KART_BODIES.length);
    if (k === null) return null;
    out.kart = k;
  }
  if (o.name !== undefined) {
    if (typeof o.name !== 'string' || o.name.length > MAX_RAW_NAME) return null;
    out.name = o.name;
  }
  return out;
}

/** Validate the host's `select` echo on the phone (it is shown on screen, so keep it clean). */
export function parseSelectEcho(m: unknown): { stage: SelectStage; name: string; loadout: Loadout } | null {
  if (typeof m !== 'object' || m === null) return null;
  const o = m as Record<string, unknown>;
  if (!isSelectStage(o.stage) || typeof o.name !== 'string') return null;
  return { stage: o.stage, name: sanitizeName(o.name), loadout: sanitizeLoadout(o.loadout) };
}

/** Validate a phone's `series` action. */
export function parseSeriesAct(m: unknown): 'menu' | 'stop' | 'cards' | null {
  const act = typeof m === 'object' && m !== null ? (m as { act?: unknown }).act : null;
  return act === 'menu' || act === 'stop' || act === 'cards' ? act : null;
}

/** Cheap structural check; data from the network is untrusted. */
export function isControllerMessage(m: unknown): m is ControllerToHost {
  return typeof m === 'object' && m !== null && CONTROLLER_TYPES.has((m as { t?: unknown }).t as string);
}

export function isHostMessage(m: unknown): m is HostToController {
  if (typeof m !== 'object' || m === null || !HOST_TYPES.has((m as { t?: unknown }).t as string)) return false;
  // A track message needs its outline; the optional rich `map` is checked by the phone (isMapData),
  // which falls back to the outline, so a bad `map` never loses the whole message.
  if ((m as { t: string }).t === 'track') {
    const { pts, w } = m as { pts?: unknown; w?: unknown };
    return Array.isArray(pts) && typeof w === 'number';
  }
  return true;
}

/** Trim and limit player names so a phone can't break the TV layout. */
export function sanitizeName(name: unknown): string {
  const s = typeof name === 'string' ? name : '';
  // eslint-disable-next-line no-control-regex
  const cleaned = s.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 12);
  return cleaned || 'Player';
}
