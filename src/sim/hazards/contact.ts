/**
 * Shared helpers for hazards with a solid body (dinosaurs, swingers): where is the road, how high is the ground beside it,
 * and how does a kart bounce off a round thing that is itself moving.
 */
import { forwardOf, type KartState } from '../kart';
import type { Track } from '../track';

/** Half a kart: added to every radius below when testing for contact (m). */
export const KART_REACH = 0.9;
/** Impacts slower than this (m/s) are a nudge, not a hit (no sound, no flash). */
const HIT_SPEED = 5;

const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
/** 0 -> 1 with zero slope at both ends. */
export const ease = (x: number) => { const t = clamp01(x); return t * t * (3 - 2 * t); };

/** A spot on the road and the directions there: r = to the right, t = along the road. */
export interface Anchor { x: number; y: number; z: number; rx: number; rz: number; tx: number; tz: number; index: number }

export function anchorAt(track: Track, s: number): Anchor {
  const c = track.pointAt(s, 0);
  const r = track.pointAt(s, 1);
  const rx = r.x - c.x;
  const rz = r.z - c.z;
  const f = forwardOf(c.heading);
  return { x: c.x, y: c.y, z: c.z, rx, rz, tx: f.x, tz: f.z, index: c.index };
}

/** Ground height beside an anchor, tabulated once every metre across the road so asking for it each frame is free. */
export class CrossSection {
  private readonly heights: number[] = [];
  constructor(track: Track, a: Anchor, private readonly half: number) {
    for (let d = -half; d <= half; d++) {
      const x = a.x + a.rx * d;
      const z = a.z + a.rz * d;
      this.heights.push(track.sample(x, z, a.index)?.height ?? track.terrain.height(x, z));
    }
  }
  at(lat: number): number {
    const f = Math.max(0, Math.min(this.heights.length - 1.001, lat + this.half));
    const i = Math.floor(f);
    return this.heights[i] + (this.heights[i + 1] - this.heights[i]) * (f - i);
  }
}

/**
 * Push a kart out of a round, moving obstacle and bounce it off. `vx, vz` = the obstacle's own velocity.
 * Returns null when they do not touch.
 */
export function bounceOff(k: KartState, x: number, z: number, reach: number, vx: number, vz: number, bounce: number, shove: number): 'hit' | 'push' | null {
  const dx = k.pos.x - x;
  const dz = k.pos.z - z;
  const dist = Math.hypot(dx, dz);
  if (dist >= reach) return null;
  const f = forwardOf(k.heading);
  const nx = dist > 1e-3 ? dx / dist : -f.x;
  const nz = dist > 1e-3 ? dz / dist : -f.z;
  k.pos.x += nx * (reach - dist);
  k.pos.z += nz * (reach - dist);
  const closing = -((k.vel.x - vx) * nx + (k.vel.z - vz) * nz);
  if (closing <= 0) return 'push';
  const hard = closing >= HIT_SPEED;
  const kick = closing * (1 + bounce) + (hard ? shove : 0);
  k.vel.x += nx * kick;
  k.vel.z += nz * kick;
  k.speed = k.vel.x * f.x + k.vel.z * f.z;
  if (hard) {
    k.driftDir = 0;
    k.driftCharge = 0;
    k.driftTier = 0;
  }
  return hard ? 'hit' : 'push';
}

/** Can anything touch this kart right now? (Being carried, in a cannon, a rocket or a Nova: no.) */
export const untouchable = (k: KartState) => k.respawnTime > 0 || !!k.flight || k.rocketTime > 0 || k.starTime > 0;
