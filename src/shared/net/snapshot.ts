/**
 * Race snapshots for remote screens: a compact BINARY picture of the race at one instant, sent about 30 times a
 * second over the unreliable channel (see docs/ARCHITECTURE.md, "Remote screen").
 *
 * Web concept: JSON would need about 6 KB for 12 karts. Here every number is "quantised": stored as a whole number in
 * a unit that is just fine enough not to be seen (positions in 1/256 m, angles in 1/65536 of a turn), in as few bytes
 * as its range needs. One snapshot is then a few hundred bytes and fits in a single network packet.
 *
 * Every snapshot is complete (it never says "same as the last one"), so a lost packet costs nothing but itself, and a
 * screen that joins in the middle of a race needs no history.
 *
 * Pure functions, no DOM. `decodeSnapshot` treats its input as untrusted: anything malformed gives null.
 *
 * Layout, little-endian (see the writer below for the exact order):
 *   header  20 bytes: magic, version, race id, seq, tick, race clock, playback rate, flags, kart count
 *   karts   27 bytes each, plus only those timers that are running (a 16-bit mask says which)
 *   boxes   count, then one bit per item box (1 = there)
 *   objects count, then 17 bytes each (peels, shots...)
 */
import { ITEM_IDS, type ItemEntityKind } from '../../sim/items/types';
import type { Surface } from '../../sim/ground';

const MAGIC = 0x54; // 'T'
/** Bump when the layout changes: a page from another version is told to reload instead of drawing nonsense. */
export const SNAPSHOT_VERSION = 1;
/** Sanity limits (the game itself never gets near them). */
const MAX_KARTS = 16;
const MAX_ENTITIES = 48;
/** Highest slot number that exists on the wire (same limit as parseSlotPairs in protocol.ts). */
export const MAX_SLOT = 31;

/** Seconds left of each effect; 0 = off (and then it costs no bytes). */
export const TIMERS = ['boost', 'stall', 'spin', 'star', 'zap', 'squash', 'rocket', 'respawn'] as const;
export type TimerName = (typeof TIMERS)[number];

export interface SnapKart {
  slot: number;
  x: number;
  y: number;
  z: number;
  heading: number;
  speed: number;
  yawRate: number;
  /** -1..1 */
  steer: number;
  /** Nearest track sample (-1 = unknown): tells an overpass from the road under it. */
  trackIndex: number;
  surface: Surface;
  grounded: boolean;
  hopping: boolean;
  trickDone: boolean;
  /** -1, 0, 1 */
  driftDir: number;
  driftTier: number;
  /** 0..1 of a full (orange) charge. */
  driftCharge: number;
  /** The phone driving this kart is connected (bots: always true). */
  connected: boolean;
  /** 1-based position in the race right now. */
  place: number;
  lap: number;
  finished: boolean;
  /** Knockout: out of the race. */
  out: boolean;
  /** Race clock at the finish (s), null while racing. */
  finishTime: number | null;
  /** Item in hand (index into ITEM_IDS), or null. */
  item: number | null;
  itemCount: number;
  itemPack: boolean;
  trailing: boolean;
  /** The item roulette is spinning. */
  rolling: boolean;
  timers: Record<TimerName, number>;
  /** Body scale (Storm), 1 = normal. */
  size: number;
  /** Slipstream charge 0..1. */
  slip: number;
  flight: { cannon: number; phase: 'load' | 'air'; t: number; duration: number } | null;
}

export interface SnapEntity {
  uid: number;
  kind: ItemEntityKind;
  owner: number;
  trailing: boolean;
  x: number;
  y: number;
  z: number;
  heading: number;
  pitch: number;
  roll: number;
}

export interface Snapshot {
  /** Which race this belongs to (the same number as in the reliable `race` message). */
  raceId: number;
  /** Goes up by one with every snapshot sent: lets the receiver drop late packets. */
  seq: number;
  /** Simulation steps since the race was set up (60 per second). This is the time axis of the playback. */
  tick: number;
  /** Race clock (s), negative during the countdown. Hazards are pure functions of it. */
  raceTime: number;
  /** How fast the host's simulation runs right now: 1 = normal, 0.3 = photo-finish slow motion, 0 = standing still. */
  rate: number;
  /** The host is showing the flyover of the track. */
  intro: boolean;
  /** The karts are held on the grid (flyover, or somebody still has to level their phone). */
  hold: boolean;
  /** The race is over. */
  done: boolean;
  karts: SnapKart[];
  boxes: boolean[];
  entities: SnapEntity[];
}

const SURFACES: readonly Surface[] = ['road', 'offroad', 'boost'];
const KINDS: readonly ItemEntityKind[] = ['slick', 'ricochet', 'seeker', 'decoy', 'hunter'];

const TURN = Math.PI * 2;
const POS = 256; // steps per metre
/** Bits of a kart's timer mask after the eight TIMERS. */
const HAS_SIZE = 1 << 8;
const HAS_SLIP = 1 << 9;
const HAS_FLIGHT = 1 << 10;
const HAS_FINISH = 1 << 11;
const KNOWN_MASK = 0xfff;

/** Writes numbers one after another; every value is rounded and clamped to its range, so nothing can wrap around. */
class Writer {
  private view = new DataView(new ArrayBuffer(2048));
  private at = 0;

  private room(n: number): number {
    if (this.at + n > this.view.byteLength) {
      const bigger = new Uint8Array(this.view.byteLength * 2);
      bigger.set(new Uint8Array(this.view.buffer));
      this.view = new DataView(bigger.buffer);
    }
    const p = this.at;
    this.at += n;
    return p;
  }

  private static fit(v: number, lo: number, hi: number): number {
    return Number.isFinite(v) ? Math.max(lo, Math.min(hi, Math.round(v))) : 0;
  }

  reset(): void {
    this.at = 0;
  }
  u8(v: number): void {
    this.view.setUint8(this.room(1), Writer.fit(v, 0, 255));
  }
  i8(v: number): void {
    this.view.setInt8(this.room(1), Writer.fit(v, -127, 127));
  }
  u16(v: number): void {
    this.view.setUint16(this.room(2), Writer.fit(v, 0, 65535), true);
  }
  i16(v: number): void {
    this.view.setInt16(this.room(2), Writer.fit(v, -32767, 32767), true);
  }
  u32(v: number): void {
    this.view.setUint32(this.room(4), Writer.fit(v, 0, 4294967295), true);
  }
  i32(v: number): void {
    this.view.setInt32(this.room(4), Writer.fit(v, -2147483647, 2147483647), true);
  }
  /** A position in metres: 24 bits, 1/256 m steps, +-32 km. */
  pos(v: number): void {
    const n = Writer.fit(v * POS, -8388607, 8388607);
    const p = this.room(3);
    this.view.setUint16(p, n & 0xffff, true);
    this.view.setInt8(p + 2, n >> 16);
  }
  /** Any angle in radians, wrapped into one turn. */
  angle(v: number): void {
    const turns = Number.isFinite(v) ? v / TURN : 0;
    this.view.setUint16(this.room(2), Math.round((turns - Math.floor(turns)) * 65536) & 0xffff, true);
  }
  /** A copy of what was written (the writer itself is reused for the next snapshot). */
  done(): ArrayBuffer {
    return (this.view.buffer as ArrayBuffer).slice(0, this.at);
  }
}

/** Reads them back. Reading past the end throws a RangeError (DataView checks), which decodeSnapshot turns into null. */
class Reader {
  private at = 0;
  constructor(private readonly view: DataView) {}
  private take(n: number): number {
    const p = this.at;
    this.at += n;
    return p;
  }
  get atEnd(): boolean {
    return this.at === this.view.byteLength;
  }
  u8(): number {
    return this.view.getUint8(this.take(1));
  }
  i8(): number {
    return this.view.getInt8(this.take(1));
  }
  u16(): number {
    return this.view.getUint16(this.take(2), true);
  }
  i16(): number {
    return this.view.getInt16(this.take(2), true);
  }
  u32(): number {
    return this.view.getUint32(this.take(4), true);
  }
  i32(): number {
    return this.view.getInt32(this.take(4), true);
  }
  pos(): number {
    const p = this.take(3);
    return ((this.view.getInt8(p + 2) << 16) | this.view.getUint16(p, true)) / POS;
  }
  /** Back in the range -PI..PI. */
  angle(): number {
    const a = (this.u16() / 65536) * TURN;
    return a > Math.PI ? a - TURN : a;
  }
}

const bit = (on: boolean, n: number) => (on ? 1 << n : 0);
const writer = new Writer();

export function encodeSnapshot(s: Snapshot): ArrayBuffer {
  const w = writer;
  w.reset();
  w.u8(MAGIC);
  w.u8(SNAPSHOT_VERSION);
  w.u16(s.raceId);
  w.u32(s.seq);
  w.u32(s.tick);
  w.i32(s.raceTime * 1000);
  w.u16(s.rate * 1000);
  w.u8(bit(s.intro, 0) | bit(s.hold, 1) | bit(s.done, 2));
  w.u8(s.karts.length);
  for (const k of s.karts) {
    w.u8(k.slot);
    w.u8(bit(k.grounded, 0) | bit(k.hopping, 1) | bit(k.trickDone, 2) | bit(k.connected, 3) | bit(k.finished, 4) | bit(k.out, 5) | (Math.max(0, SURFACES.indexOf(k.surface)) << 6));
    w.u8((k.driftDir + 1) | (Math.max(0, Math.min(2, k.driftTier)) << 2) | bit(k.rolling, 4) | bit(k.trailing, 5) | bit(k.itemPack, 6));
    w.pos(k.x);
    w.pos(k.y);
    w.pos(k.z);
    w.angle(k.heading);
    w.i16(k.speed * 100);
    w.i16(k.yawRate * 1000);
    w.i8(k.steer * 127);
    w.i16(k.trackIndex);
    w.u8(k.driftCharge * 255);
    w.u8(k.place);
    w.u8(k.lap);
    w.u8(k.item === null ? 0 : ((k.item + 1) & 0x1f) | (Math.max(0, Math.min(7, k.itemCount)) << 5));
    let mask = 0;
    TIMERS.forEach((t, i) => (mask |= bit(k.timers[t] > 0, i)));
    if (Math.abs(k.size - 1) > 0.002) mask |= HAS_SIZE;
    if (k.slip > 0) mask |= HAS_SLIP;
    if (k.flight) mask |= HAS_FLIGHT;
    if (k.finishTime !== null) mask |= HAS_FINISH;
    w.u16(mask);
    for (const t of TIMERS) if (k.timers[t] > 0) w.u16(Math.max(1, k.timers[t] * 1000));
    if (mask & HAS_SIZE) w.u8(k.size * 200);
    if (mask & HAS_SLIP) w.u8(Math.max(1, k.slip * 255));
    if (k.flight) {
      w.u8(k.flight.cannon | bit(k.flight.phase === 'air', 7));
      w.u16(k.flight.t * 1000);
      w.u16(k.flight.duration * 1000);
    }
    if (k.finishTime !== null) w.u32(k.finishTime * 1000);
  }
  w.u8(s.boxes.length);
  for (let i = 0; i < s.boxes.length; i += 8) {
    let b = 0;
    for (let j = 0; j < 8; j++) b |= bit(s.boxes[i + j] === true, j);
    w.u8(b);
  }
  const n = Math.min(MAX_ENTITIES, s.entities.length);
  w.u8(n);
  for (let i = 0; i < n; i++) {
    const e = s.entities[i];
    w.u16(e.uid & 0xffff);
    w.u8(Math.max(0, KINDS.indexOf(e.kind)) | bit(e.trailing, 7));
    w.u8(e.owner);
    w.pos(e.x);
    w.pos(e.y);
    w.pos(e.z);
    w.angle(e.heading);
    w.i8((e.pitch * 127) / Math.PI);
    w.i8((e.roll * 127) / Math.PI);
  }
  return w.done();
}

/** Bytes -> snapshot, or null for anything that is not a well-formed snapshot of this version. */
export function decodeSnapshot(data: unknown): Snapshot | null {
  let view: DataView;
  if (data instanceof ArrayBuffer) view = new DataView(data);
  else if (ArrayBuffer.isView(data)) view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  else return null;
  try {
    return read(new Reader(view));
  } catch {
    return null; // (ran off the end: a cut-off packet)
  }
}

function read(r: Reader): Snapshot | null {
  if (r.u8() !== MAGIC || r.u8() !== SNAPSHOT_VERSION) return null;
  const raceId = r.u16();
  const seq = r.u32();
  const tick = r.u32();
  const raceTime = r.i32() / 1000;
  const rate = r.u16() / 1000;
  const flags = r.u8();
  const count = r.u8();
  if (rate > 4 || flags > 7 || count === 0 || count > MAX_KARTS) return null;
  const karts: SnapKart[] = [];
  const seen = new Set<number>();
  for (let i = 0; i < count; i++) {
    const k = readKart(r, count);
    if (!k || seen.has(k.slot)) return null;
    seen.add(k.slot);
    karts.push(k);
  }
  const boxes: boolean[] = new Array(r.u8());
  for (let i = 0; i < boxes.length; i += 8) {
    const b = r.u8();
    for (let j = 0; j < 8 && i + j < boxes.length; j++) boxes[i + j] = (b & (1 << j)) !== 0;
  }
  const n = r.u8();
  if (n > MAX_ENTITIES) return null;
  const entities: SnapEntity[] = [];
  for (let i = 0; i < n; i++) {
    const uid = r.u16();
    const kb = r.u8();
    const owner = r.u8();
    const kind = KINDS[kb & 0x7f];
    if (!kind || owner > MAX_SLOT) return null;
    entities.push({ uid, kind, owner, trailing: (kb & 0x80) !== 0, x: r.pos(), y: r.pos(), z: r.pos(), heading: r.angle(), pitch: (r.i8() * Math.PI) / 127, roll: (r.i8() * Math.PI) / 127 });
  }
  if (!r.atEnd) return null;
  return { raceId, seq, tick, raceTime, rate, intro: (flags & 1) !== 0, hold: (flags & 2) !== 0, done: (flags & 4) !== 0, karts, boxes, entities };
}

function readKart(r: Reader, count: number): SnapKart | null {
  const slot = r.u8();
  const f = r.u8();
  const g = r.u8();
  const surface = SURFACES[f >> 6];
  const driftDir = (g & 3) - 1;
  const driftTier = (g >> 2) & 3;
  if (slot > MAX_SLOT || !surface || driftDir > 1 || driftTier > 2 || g & 0x80) return null;
  const x = r.pos();
  const y = r.pos();
  const z = r.pos();
  const heading = r.angle();
  const speed = r.i16() / 100;
  const yawRate = r.i16() / 1000;
  const steer = Math.max(-1, r.i8() / 127);
  const trackIndex = r.i16();
  const driftCharge = r.u8() / 255;
  const place = r.u8();
  const lap = r.u8();
  const ib = r.u8();
  const item = (ib & 0x1f) === 0 ? null : (ib & 0x1f) - 1;
  if (place < 1 || place > count || (item !== null && item >= ITEM_IDS.length)) return null;
  const mask = r.u16();
  if (mask & ~KNOWN_MASK) return null;
  const timers = {} as Record<TimerName, number>;
  TIMERS.forEach((t, i) => (timers[t] = mask & (1 << i) ? r.u16() / 1000 : 0));
  const size = mask & HAS_SIZE ? r.u8() / 200 : 1;
  const slip = mask & HAS_SLIP ? r.u8() / 255 : 0;
  let flight: SnapKart['flight'] = null;
  if (mask & HAS_FLIGHT) {
    const c = r.u8();
    flight = { cannon: c & 0x7f, phase: c & 0x80 ? 'air' : 'load', t: r.u16() / 1000, duration: r.u16() / 1000 };
  }
  const finishTime = mask & HAS_FINISH ? r.u32() / 1000 : null;
  return {
    slot, x, y, z, heading, speed, yawRate, steer, trackIndex, surface, driftDir, driftTier, driftCharge, place, lap, item, timers, size, slip, flight, finishTime,
    grounded: (f & 1) !== 0, hopping: (f & 2) !== 0, trickDone: (f & 4) !== 0, connected: (f & 8) !== 0, finished: (f & 16) !== 0, out: (f & 32) !== 0,
    itemCount: ib >> 5, rolling: (g & 16) !== 0, trailing: (g & 32) !== 0, itemPack: (g & 64) !== 0,
  };
}

/**
 * Is sequence number `a` newer than `b`? (Works for 32-bit counters that wrap around, though a host would have to
 * send snapshots for four years to get there.)
 */
export function isNewer(a: number, b: number): boolean {
  return ((a - b) | 0) > 0;
}
