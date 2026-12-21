/**
 * Swinger: one big thing that keeps moving from side to side across the road. The rules are the same everywhere, the look
 * belongs to the track (`skin`): a crate on a crane (Dockside Loop), a log on ropes (Autumn Speedway), a giant bumblebee
 * (Cloud Garden), a giant snail (Mushroom Valley) or a spinning star (Rainbow Route).
 *
 * It is always visible and never changes its rhythm, so it needs no warning: you see it, you pick a side. Touching it
 * bounces you off (no spin-out), which costs speed and your drift.
 *
 *   sideways position = span * sin(2 pi t / period)
 *
 * That is exactly how a pendulum with a small swing moves: fastest in the middle, still for a moment at each end.
 */
import type { SwingerDef } from '../../track/hazardTypes';
import type { KartConfig } from '../config';
import type { KartState } from '../kart';
import type { Track } from '../track';
import { anchorAt, bounceOff, CrossSection, KART_REACH, untouchable, type Anchor } from './contact';
import type { Hazard, HazardPose } from './types';

/** Length (m) of the ropes of a hanging swinger: this decides how much it rises towards the ends of its swing. */
export const ROPE = 15;
/** Radius (m) and how high the middle floats above the road, per look. */
const BODY: Record<SwingerDef['skin'], { radius: number; lift: number; hangs: boolean }> = {
  crate: { radius: 1.6, lift: 1.75, hangs: true },
  log: { radius: 1.5, lift: 1.7, hangs: true },
  bee: { radius: 1.6, lift: 1.9, hangs: false },
  snail: { radius: 1.7, lift: 0, hangs: false },
  star: { radius: 1.6, lift: 1.9, hangs: false },
};

export class Swinger implements Hazard {
  readonly kind = 'swinger' as const;
  readonly skin: SwingerDef['skin'];
  readonly s: number;
  readonly radius: number;
  readonly hangs: boolean;
  readonly span: number;
  readonly period: number;
  /** The spot on the road below the middle of the swing (the view hangs the ropes from above it). */
  readonly anchor: Anchor;
  private readonly lift: number;
  private readonly w: number;
  private readonly phase: number;
  private readonly ground: CrossSection;

  constructor(readonly id: number, def: SwingerDef, track: Track) {
    const body = BODY[def.skin];
    this.skin = def.skin;
    this.radius = body.radius;
    this.lift = body.lift;
    this.hangs = body.hangs;
    this.span = def.span ?? track.def.width / 2;
    this.period = def.period;
    this.w = (Math.PI * 2) / def.period;
    this.phase = def.phase ?? 0;
    this.s = track.sAt(def.at);
    this.anchor = anchorAt(track, this.s);
    this.ground = new CrossSection(track, this.anchor, Math.ceil(this.span + 2));
  }

  /** Metres right of the road centre, and its sideways speed (m/s). */
  private swing(time: number): { lat: number; speed: number } {
    const a = this.w * (time - this.phase);
    return { lat: this.span * Math.sin(a), speed: this.span * this.w * Math.cos(a) };
  }

  pose(time: number): HazardPose {
    const { lat, speed } = this.swing(time);
    const a = this.anchor;
    // A weight on a rope travels on an arc: higher at the ends. The others follow the ground.
    const y = this.hangs ? a.y + ROPE - Math.sqrt(ROPE * ROPE - lat * lat) : this.ground.at(lat);
    return { phase: 'idle', t: 0, x: a.x + a.rx * lat, y: y + this.lift, z: a.z + a.rz * lat, lat, speed, radius: this.radius };
  }

  affect(k: KartState, time: number, _dt: number, _c: KartConfig): 'hit' | 'push' | null {
    if (untouchable(k)) return null;
    const p = this.pose(time);
    const y = Number(p.y);
    if (k.pos.y > y + this.radius + 0.4 || k.pos.y < y - this.radius - 3) return null;
    const v = Number(p.speed);
    return bounceOff(k, Number(p.x), Number(p.z), this.radius + KART_REACH, this.anchor.rx * v, this.anchor.rz * v, 0.3, 1.5);
  }

  danger(_s: number, d: number, time: number, ahead: number): number {
    for (const dt of [-0.25, 0, 0.25]) if (Math.abs(this.swing(time + ahead + dt).lat - d) < this.radius + KART_REACH + 0.8) return 1;
    return 0;
  }
}
