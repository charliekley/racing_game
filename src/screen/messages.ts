/**
 * What the host and a REMOTE SCREEN say to each other over the reliable channel (JSON). The race itself does not
 * travel here: that is the binary snapshot stream (src/shared/net/snapshot.ts). Here go the things that must arrive:
 * who plays, which race starts, one-off events (hits, laps, GO...), the results.
 *
 * Everything received is untrusted: each message has a parse function that returns a clean copy or null.
 */
import { CHARACTERS, KART_BODIES, sanitizeLoadout, type Loadout } from '../shared/characters';
import { KART_COLORS, FIRST_FILL_BOT_SLOT } from '../shared/colors';
import { MAX_SLOT } from '../shared/net/snapshot';
import { sanitizeName, type GamePhase } from '../shared/protocol';
import { sanitizeWins } from '../shared/wins';
import { ITEM_IDS } from '../sim/items/types';
import type { WorldEvent } from '../sim/world';

/** Bump when these messages change incompatibly. */
export const SCREEN_VERSION = 1;

// --- Screen -> host ------------------------------------------------------------------------------------------

/** The first thing a remote screen says (a phone says `hello`): "I only watch". */
export interface WatchMessage {
  t: 'watch';
  v: number;
}

export function isWatchMessage(m: unknown): m is WatchMessage {
  return typeof m === 'object' && m !== null && (m as { t?: unknown }).t === 'watch' && typeof (m as { v?: unknown }).v === 'number';
}

// --- Host -> screen ------------------------------------------------------------------------------------------

/** Somebody in the lobby. */
export interface ScreenPlayer {
  slot: number;
  name: string;
  /** Index into KART_COLORS. */
  color: number;
}

/** One kart of a race. */
export interface ScreenRacer extends ScreenPlayer {
  bot: boolean;
  loadout: Loadout;
  wins: number;
}

/** Everything needed to build the same race on another computer. */
export interface RaceSetup {
  /** Random number of this race; the snapshots carry it too. */
  id: number;
  /** Track name (the screen looks it up in its own list). */
  track: string;
  laps: number;
  knockout: boolean;
  mirror: boolean;
  timeTrial: boolean;
  /** In grid order: people first, then the fill-in bots. */
  racers: ScreenRacer[];
}

export interface ScreenResultRow {
  place: number;
  name: string;
  /** CSS hex colour. */
  color: string;
  time: string;
  best: string;
  /** Points earned in this race (Grand Prix, Loser picks). */
  gain: number | null;
}

export interface ScreenResults {
  heading: string;
  rows: ScreenResultRow[];
  /** Series standings, best first; empty for a single race. */
  standings: { name: string; color: string; points: number }[];
}

export type HostToScreen =
  | { t: 'welcome'; v: number }
  | { t: 'reject'; reason: 'version' | 'full' }
  | { t: 'players'; phase: GamePhase; list: ScreenPlayer[] }
  | ({ t: 'race' } & RaceSetup)
  /** Events of one simulation tick. The screen plays them when its (slightly late) picture reaches that tick. */
  | { t: 'ev'; id: number; tick: number; list: WorldEvent[] }
  | ({ t: 'results' } & ScreenResults)
  | { t: 'paused'; on: boolean }
  | { t: 'ping'; id: number; sentAt: number };

type Obj = Record<string, unknown>;
const obj = (x: unknown): Obj | null => (typeof x === 'object' && x !== null && !Array.isArray(x) ? (x as Obj) : null);
const int = (x: unknown, lo: number, hi: number): x is number => typeof x === 'number' && Number.isInteger(x) && x >= lo && x <= hi;
const text = (x: unknown, max: number): string => (typeof x === 'string' ? x.slice(0, max) : '');
const hex = (x: unknown): string => (typeof x === 'string' && /^#[0-9a-f]{6}$/i.test(x) ? x : '#888888');

const PHASES: readonly GamePhase[] = ['lobby', 'countdown', 'race', 'results'];
const MAX_LIST = 16;

function parsePlayer(x: unknown): ScreenPlayer | null {
  const o = obj(x);
  if (!o || !int(o.slot, 0, MAX_SLOT)) return null;
  return { slot: o.slot, name: sanitizeName(o.name), color: int(o.color, 0, KART_COLORS.length - 1) ? o.color : 0 };
}

/** Map a list with a parser; null if it is not a list, too long, or any entry is bad. */
function parseList<T>(x: unknown, max: number, parse: (e: unknown) => T | null): T[] | null {
  if (!Array.isArray(x) || x.length > max) return null;
  const out: T[] = [];
  for (const e of x) {
    const v = parse(e);
    if (v === null) return null;
    out.push(v);
  }
  return out;
}

export function parsePlayers(m: unknown): { phase: GamePhase; list: ScreenPlayer[] } | null {
  const o = obj(m);
  const list = parseList(o?.list, 4, (p) => {
    const q = parsePlayer(p);
    return q && q.slot < FIRST_FILL_BOT_SLOT ? q : null; // people only
  });
  if (!o || !list || !(PHASES as readonly unknown[]).includes(o.phase)) return null;
  return { phase: o.phase as GamePhase, list };
}

export function parseRace(m: unknown): RaceSetup | null {
  const o = obj(m);
  if (!o || !int(o.id, 0, 65535) || typeof o.track !== 'string' || !int(o.laps, 1, 99)) return null;
  const racers = parseList(o.racers, MAX_LIST, (x) => {
    const p = parsePlayer(x);
    const r = obj(x);
    const l = obj(r?.loadout);
    if (!p || !r || !l || !int(l.character, 0, CHARACTERS.length - 1) || !int(l.kart, 0, KART_BODIES.length - 1)) return null;
    return { ...p, bot: r.bot === true, loadout: sanitizeLoadout(l), wins: sanitizeWins(r.wins) };
  });
  if (!racers || racers.length === 0 || new Set(racers.map((r) => r.slot)).size !== racers.length) return null;
  return { id: o.id, track: o.track, laps: o.laps, knockout: o.knockout === true, mirror: o.mirror === true, timeTrial: o.timeTrial === true, racers };
}

export function parseResults(m: unknown): ScreenResults | null {
  const o = obj(m);
  if (!o) return null;
  const rows = parseList(o.rows, MAX_LIST, (x) => {
    const r = obj(x);
    if (!r || !int(r.place, 0, MAX_LIST)) return null;
    return { place: r.place, name: text(r.name, 16), color: hex(r.color), time: text(r.time, 16), best: text(r.best, 16), gain: int(r.gain, 0, 9999) ? r.gain : null };
  });
  const standings = parseList(o.standings, MAX_LIST, (x) => {
    const r = obj(x);
    return r && int(r.points, 0, 99999) ? { name: text(r.name, 16), color: hex(r.color), points: r.points } : null;
  });
  return rows && standings ? { heading: text(o.heading, 60), rows, standings } : null;
}

// --- Events --------------------------------------------------------------------------------------------------

type Check = (x: unknown) => boolean;
const isSlot: Check = (x) => int(x, 0, MAX_SLOT);
const isSlotOrNull: Check = (x) => x === null || isSlot(x);
const isNum: Check = (x) => typeof x === 'number' && Math.abs(x) < 1e5; // (NaN fails the comparison)
const isSmall: Check = (x) => int(x, 0, 255);
const isWord: Check = (x) => typeof x === 'string' && /^[a-z]{1,20}$/i.test(x);
const isItem: Check = (x) => (ITEM_IDS as readonly unknown[]).includes(x);
const isSlots: Check = (x) => Array.isArray(x) && x.length <= MAX_LIST && x.every(isSlot);
const isHeld: Check = (x) => isItem(obj(x)?.id) && isSmall(obj(x)?.count);

/**
 * Every event the simulation can raise, with the check for each of its fields; null = not sent to screens.
 * The type makes the compiler complain here when a new event kind is added to the game.
 */
const EVENTS: Record<WorldEvent['kind'], Record<string, Check> | null> = {
  go: {},
  done: {},
  startBoost: { slot: isSlot, perfect: (x) => typeof x === 'boolean' },
  perfectStart: { slot: isSlot },
  stall: { slot: isSlot },
  lap: { slot: isSlot, lap: isSmall, lapTime: isNum },
  finish: { slot: isSlot, place: isSmall, time: isNum },
  photoFinish: { slots: (x) => isSlots(x) && (x as unknown[]).length === 2, gap: isNum },
  offCourse: null, // (World turns it into `respawn`)
  knockout: { slot: isSlot, place: isSmall, lap: isSmall },
  wall: { slot: isSlot, impact: isNum },
  kart: { slot: isSlot, impact: isNum },
  boostPad: { slot: isSlot },
  respawn: { slot: isSlot },
  itemBox: { slot: isSlot },
  itemGet: { slot: isSlot, item: isHeld },
  itemUse: { slot: isSlot, id: isItem },
  hit: { slot: isSlot, by: isWord, attacker: isSlotOrNull },
  blocked: { slot: isSlot, by: isWord },
  blast: { x: isNum, y: isNum, z: isNum, attacker: isSlot, target: isSlotOrNull },
  jumbled: { slot: isSlot, attacker: isSlot },
  shrunk: { slot: isSlot, attacker: isSlot },
  squashed: { slot: isSlot, by: isSlot },
  sip: { slot: isSlot, attacker: isSlot },
  rocketEnd: { slot: isSlot },
  itemDestroyed: { x: isNum, z: isNum },
  cannonFire: { slot: isSlot, cannon: isSmall },
  cannonLand: { slot: isSlot, cannon: isSmall },
  bounce: { slot: isSlot, cap: isSmall },
  botMood: { slot: isSlot, mood: isWord },
  hazardWarn: { hazard: isSmall, type: isWord, near: isSlots },
  hazardFire: { hazard: isSmall, type: isWord, near: isSlots },
  hazardHit: { slot: isSlot, hazard: isSmall, type: isWord },
  slipCharge: null, // one per tick while drafting: too many. The snapshot carries the charge instead.
  slipBoost: { slot: isSlot },
  combo: { slot: isSlot },
  hop: { slot: isSlot },
  driftStart: null, // only the phones care
  driftEnd: null,
  driftTier: { slot: isSlot, tier: isSmall },
  miniTurbo: { slot: isSlot, tier: isSmall },
  trick: { slot: isSlot },
  trickBoost: { slot: isSlot },
  land: { slot: isSlot, fallSpeed: isNum },
};

/** Host side: the events worth sending, with only the listed fields and numbers rounded to centimetres / hundredths. */
export function packEvents(events: readonly WorldEvent[]): WorldEvent[] {
  const out: WorldEvent[] = [];
  for (const e of events) {
    const spec = EVENTS[e.kind];
    if (!spec) continue;
    const src = e as unknown as Obj;
    const o: Obj = { kind: e.kind };
    for (const f of Object.keys(spec)) {
      const v = src[f];
      o[f] = typeof v === 'number' ? Math.round(v * 100) / 100 : v;
    }
    out.push(o as unknown as WorldEvent);
  }
  return out;
}

/** Screen side: the well-formed events of an `ev` message (a bad entry is skipped, the others still count). */
export function parseEvents(m: unknown): { id: number; tick: number; list: WorldEvent[] } | null {
  const o = obj(m);
  if (!o || !int(o.id, 0, 65535) || !int(o.tick, 0, 0xffffffff) || !Array.isArray(o.list) || o.list.length > 200) return null;
  const list: WorldEvent[] = [];
  for (const x of o.list) {
    const e = obj(x);
    if (!e || typeof e.kind !== 'string' || !Object.hasOwn(EVENTS, e.kind)) continue;
    const spec = EVENTS[e.kind as WorldEvent['kind']];
    if (!spec || !Object.entries(spec).every(([f, ok]) => ok(e[f]))) continue;
    const clean: Obj = { kind: e.kind };
    for (const f of Object.keys(spec)) clean[f] = e[f];
    list.push(clean as unknown as WorldEvent);
  }
  return { id: o.id, tick: o.tick, list };
}
