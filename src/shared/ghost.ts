/**
 * A GHOST: one recorded time trial run, played back as a see-through kart to race against.
 *
 * What is kept is what the kart LOOKED like (position, direction, drifting...) ten times a second, not which buttons were
 * pressed: replaying inputs would only work as long as the physics never change by a hair. In between, positions are
 * blended. Each frame is packed into 10 bytes, so a 3-minute run is about 18 KB, or 24 KB as text ("base64": bytes
 * written with 64 harmless characters, so they fit in JSON).
 */
import { sanitizeLoadout, type Loadout } from './characters';
import { sanitizeName } from './protocol';

export const GHOST_RATE = 10; // frames per second
const BYTES = 10;
const POS_UNIT = 1 / 32; // m; 16 bits reach +-1024 m
const TURN = 65536 / (Math.PI * 2);
/** Longer runs are not recorded (6 minutes). */
export const GHOST_MAX_FRAMES = 6 * 60 * GHOST_RATE;

export interface GhostFrame {
  x: number;
  y: number;
  z: number;
  heading: number;
  steer: number;
  driftDir: -1 | 0 | 1;
  driftTier: 0 | 1 | 2;
  boosting: boolean;
  grounded: boolean;
}

export interface Ghost {
  name: string;
  /** Finish time (s). */
  time: number;
  loadout: Loadout;
  /** Race clock at the end of each lap. */
  laps: number[];
  /** The packed frames, as base64 text. */
  data: string;
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

export class GhostRecorder {
  private readonly frames: GhostFrame[] = [];

  /** Call every tick with the race clock; keeps one frame per 1/GHOST_RATE s. */
  add(time: number, f: GhostFrame): void {
    if (this.frames.length < GHOST_MAX_FRAMES && time * GHOST_RATE >= this.frames.length - 1e-6) this.frames.push({ ...f });
  }

  /** The packed run; null if it was too long to keep. */
  pack(): string | null {
    if (this.frames.length < 2 || this.frames.length >= GHOST_MAX_FRAMES) return null;
    const view = new DataView(new ArrayBuffer(this.frames.length * BYTES));
    this.frames.forEach((f, i) => {
      const at = i * BYTES;
      [f.x, f.y, f.z].forEach((v, j) => view.setInt16(at + j * 2, clamp(Math.round(v / POS_UNIT), -32768, 32767), true));
      view.setInt16(at + 6, Math.round(f.heading * TURN), true); // (setInt16 keeps the low 16 bits: exactly "modulo one turn")
      view.setInt8(at + 8, clamp(Math.round(f.steer * 127), -127, 127));
      view.setUint8(at + 9, (f.driftDir + 1) | (f.driftTier << 2) | (f.boosting ? 16 : 0) | (f.grounded ? 32 : 0));
    });
    let text = '';
    for (const b of new Uint8Array(view.buffer)) text += String.fromCharCode(b);
    return btoa(text);
  }
}

/** Plays a packed run. */
export class GhostTrack {
  private constructor(private readonly view: DataView, readonly count: number) {}

  /** null if the text is damaged (it can come from the internet). */
  static unpack(data: string): GhostTrack | null {
    try {
      const text = atob(data);
      const count = text.length / BYTES;
      if (!Number.isInteger(count) || count < 2 || count > GHOST_MAX_FRAMES) return null;
      return new GhostTrack(new DataView(Uint8Array.from(text, (c) => c.charCodeAt(0)).buffer), count);
    } catch {
      return null; // not base64
    }
  }

  private frame(i: number): GhostFrame {
    const at = i * BYTES;
    const pos = (j: number) => this.view.getInt16(at + j * 2, true) * POS_UNIT;
    const flags = this.view.getUint8(at + 9);
    return {
      x: pos(0), y: pos(1), z: pos(2),
      heading: this.view.getInt16(at + 6, true) / TURN,
      steer: this.view.getInt8(at + 8) / 127,
      driftDir: clamp((flags & 3) - 1, -1, 1) as GhostFrame['driftDir'],
      driftTier: Math.min(2, (flags >> 2) & 3) as GhostFrame['driftTier'],
      boosting: (flags & 16) !== 0,
      grounded: (flags & 32) !== 0,
    };
  }

  /** Where the ghost is at a race time, with its speed (m/s). Before the start / after the end it stands still. */
  at(time: number): GhostFrame & { speed: number } {
    const u = clamp(time * GHOST_RATE, 0, this.count - 1);
    const i = Math.min(this.count - 2, Math.floor(u));
    const t = u - i;
    const a = this.frame(i);
    const b = this.frame(i + 1);
    const mix = (p: number, q: number) => p + (q - p) * t;
    let turn = b.heading - a.heading;
    turn -= Math.round(turn / (Math.PI * 2)) * Math.PI * 2; // the short way round
    const moving = time > 0 && u < this.count - 1;
    return {
      ...a,
      x: mix(a.x, b.x), y: mix(a.y, b.y), z: mix(a.z, b.z),
      heading: a.heading + turn * t,
      steer: mix(a.steer, b.steer),
      speed: moving ? Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z) * GHOST_RATE : 0,
    };
  }
}

const isTime = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x) && x > 0 && x < 3600;

/** A clean copy of a stored or downloaded ghost, or null. */
export function parseGhost(x: unknown): Ghost | null {
  const o = x as Record<string, unknown> | null;
  if (typeof o !== 'object' || o === null || !isTime(o.time) || typeof o.data !== 'string') return null;
  if (!Array.isArray(o.laps) || o.laps.length > 20 || !o.laps.every(isTime)) return null;
  if (!GhostTrack.unpack(o.data)) return null;
  return { name: sanitizeName(o.name), time: o.time, loadout: sanitizeLoadout(o.loadout as Loadout), laps: [...(o.laps as number[])], data: o.data };
}
