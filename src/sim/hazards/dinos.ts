/**
 * The dinosaurs of Thunderfoot Park. Three obstacles, one idea: they are ANIMALS, so you read their body language
 * instead of a light or a sign.
 *
 *  - Longneck: a gentle giant you drive UNDER. Either it stands over the road and stamps its feet one after another
 *    ('straddle'), or it strolls across the road ('cross'). Only its feet matter: a planted foot is a tree trunk you
 *    bounce off, a foot coming DOWN flattens you.
 *  - Rex: stands beside the road, rears up and roars (the warning), then snaps its jaws at one part of the road.
 *  - Herd: a pack of small runners that dashes across, first one way, then the other. Bumping one knocks you off line.
 *
 * Like every hazard they are PURE functions of the race clock: same time in, same pose out. The renderer draws them
 * from the very same feet and head positions the rules use, so what you see is exactly what can hit you.
 */
import type { HerdDef, LongneckDef, RexDef } from '../../track/hazardTypes';
import type { KartConfig } from '../config';
import { forwardOf, spinOut, type KartState } from '../kart';
import { anchorAt, bounceOff, CrossSection, ease, KART_REACH, untouchable, type Anchor } from './contact';
import type { Track } from '../track';
import { cyclePose, wrap } from './cycle';
import type { Hazard, HazardPose } from './types';

// ---------------------------------------------------------------------------------------------------------------
// Longneck
// ---------------------------------------------------------------------------------------------------------------

/** Radius of a foot (m) at scale 1, and how high it is lifted. */
export const FOOT_RADIUS = 1.35;
const FOOT_LIFT = 3.4;
/** Below this height (m) a raised foot touches a kart driving under it. */
const CLEARANCE = 1.7;
/** A foot coming down flattens karts a little outside its sole too. */
const STOMP_EXTRA = 0.7;
/** Feet relative to the body centre: along its spine and to its side (m), in the order they stamp. */
const FEET: readonly { along: number; side: number }[] = [
  { along: 6, side: -1 }, { along: -6, side: 1 }, { along: 6, side: 1 }, { along: -6, side: -1 },
];
/** Walking: length of one stride (m) and the part of it a foot stays on the ground. */
const STRIDE = 7;
const STANCE = 0.68;

export interface Foot {
  x: number; y: number; z: number;
  /** Height of the sole above the ground (m). */
  lift: number;
  /** True while it is on its way down: this is what flattens a kart. */
  falling: boolean;
}

export class Longneck implements Hazard {
  readonly kind = 'longneck' as const;
  readonly s: number;
  readonly halfLength: number;
  readonly mode: 'straddle' | 'cross';
  readonly scale: number;
  private readonly period: number;
  private readonly phase: number;
  private readonly span: number;
  /** Half the distance between its left and right feet (m). */
  private readonly gauge: number;
  private readonly a: Anchor;
  private readonly ground: CrossSection;
  /** Ground under the front and rear feet of a straddling longneck follows the road, which may climb. */
  private readonly slope: number;

  constructor(readonly id: number, def: LongneckDef, private readonly track: Track) {
    this.mode = def.mode;
    this.scale = def.scale ?? 1;
    this.period = def.period;
    this.phase = def.phase ?? 0;
    this.span = def.span ?? 30;
    this.gauge = def.gauge ?? (def.mode === 'straddle' ? 5.3 : 3.4);
    this.s = track.sAt(def.at);
    this.halfLength = def.mode === 'straddle' ? 6 * this.scale + 2 : 5;
    this.a = anchorAt(track, this.s);
    this.ground = new CrossSection(track, this.a, Math.ceil(this.span + 10));
    this.slope = (track.pointAt(this.s + 6).y - track.pointAt(this.s - 6).y) / 12;
  }

  /** Where the body is. `yaw` is its heading; `walk` the metres walked so far (always growing, so legs never run backwards). */
  body(time: number): { x: number; y: number; z: number; yaw: number; lat: number; speed: number; walk: number } {
    const { a } = this;
    const right = Math.atan2(a.rx, a.rz);
    if (this.mode === 'straddle') {
      // Faces the traffic: you see its head first, then go under it.
      return { x: a.x, y: a.y, z: a.z, yaw: Math.atan2(-a.tx, -a.tz), lat: 0, speed: 0, walk: 0 };
    }
    const w = (Math.PI * 2) / this.period;
    const ang = w * (time - this.phase);
    const lat = this.span * Math.sin(ang);
    const c = Math.cos(ang);
    // Metres walked = the area under |cos|: every half period adds another 2 x span.
    const half = Math.floor((ang + Math.PI / 2) / Math.PI);
    const walk = this.span * (2 * half + (half % 2 === 0 ? 1 : -1) * Math.sin(ang));
    // It turns round out in the trees, swinging through "along the road" while it is almost standing still.
    const face = Math.max(-1, Math.min(1, c / 0.3));
    return { x: a.x + a.rx * lat, y: this.ground.at(lat), z: a.z + a.rz * lat, yaw: right + (Math.PI * (1 - face)) / 2, lat, speed: this.span * w * Math.abs(c), walk };
  }

  /** The four feet at race time `time`. */
  feet(time: number): Foot[] {
    const b = this.body(time);
    const f = forwardOf(b.yaw);
    return FEET.map((foot, i) => {
      let along = foot.along * this.scale;
      let lift = 0;
      let falling = false;
      if (this.mode === 'straddle') {
        // One foot at a time: up slowly, a beat in the air (the tell), then down hard.
        const q = wrap(time - this.phase - (i * this.period) / 4, this.period) / (this.period / 4);
        if (q < 0.4) lift = ease(q / 0.4);
        else if (q < 0.68) lift = 1 + 0.12 * Math.sin(((q - 0.4) / 0.28) * Math.PI);
        else if (q < 0.8) { lift = 1 - ((q - 0.68) / 0.12) ** 2; falling = true; }
      } else {
        // A walk: each foot stands still on the ground while the body passes over it, then swings to its next print.
        const step = b.walk / STRIDE + [0, 0.25, 0.5, 0.75][i];
        const n = Math.floor(step);
        const u = step - n;
        const swing = u < STANCE ? 0 : (u - STANCE) / (1 - STANCE);
        along += STRIDE * (n + ease(swing) - step + STANCE / 2 + 0.16);
        lift = Math.sin(Math.PI * Math.min(1, swing)) * 0.75;
        falling = swing > 0.55 && b.speed > 1;
      }
      const side = foot.side * this.gauge;
      // (cross product: the body's right is (f.z, -f.x) in this left-handed ground plane)
      const x = b.x + f.x * along + f.z * side;
      const z = b.z + f.z * along - f.x * side;
      const lat = (x - this.a.x) * this.a.rx + (z - this.a.z) * this.a.rz;
      const ds = (x - this.a.x) * this.a.tx + (z - this.a.z) * this.a.tz;
      return { x, y: this.ground.at(lat) + ds * this.slope, z, lift: lift * FOOT_LIFT * this.scale, falling };
    });
  }

  pose(time: number): HazardPose {
    const b = this.body(time);
    const near = this.mode === 'straddle' || Math.abs(b.lat) < this.track.def.width / 2 + 8;
    // 'active' pulses with each stomp near the road: that is when the thud plays.
    const stomp = near && this.feet(time).some((f) => f.falling);
    return { phase: stomp ? 'active' : 'idle', t: 0, x: b.x, y: b.y, z: b.z, yaw: b.yaw };
  }

  affect(k: KartState, time: number, _dt: number, c: KartConfig): 'hit' | 'push' | null {
    if (untouchable(k)) return null;
    const r = FOOT_RADIUS * this.scale + KART_REACH;
    // Cheap reject: nobody is anywhere near the animal most of the time.
    if (Math.hypot(k.pos.x - this.a.x, k.pos.z - this.a.z) > this.span + 20) return null;
    for (const f of this.feet(time)) {
      if (f.lift > CLEARANCE || k.pos.y > f.y + f.lift + 6 * this.scale || k.pos.y < f.y - 3) continue;
      if (f.falling) {
        if (k.invulnTime > 0 || Math.hypot(k.pos.x - f.x, k.pos.z - f.z) > r + STOMP_EXTRA) continue;
        spinOut(k, c);
        k.grounded = false;
        k.vel.y = 6; // the ground jumps
        return 'hit';
      }
      const hit = bounceOff(k, f.x, f.z, r, 0, 0, 0.45, 2);
      if (hit) return hit;
    }
    return null;
  }

  danger(_s: number, d: number, time: number, ahead: number): number {
    const need = FOOT_RADIUS * this.scale + KART_REACH + 0.7;
    // The kart sweeps past front and rear feet at slightly different times: look around the arrival.
    for (const dt of [-0.3, 0, 0.3, 0.6]) {
      for (const f of this.feet(time + ahead + dt)) {
        if (f.lift > CLEARANCE + 1 && !f.falling) continue;
        const lat = (f.x - this.a.x) * this.a.rx + (f.z - this.a.z) * this.a.rz;
        if (Math.abs(lat - d) < need) return 1;
      }
    }
    return 0;
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Rex
// ---------------------------------------------------------------------------------------------------------------

/** Radius (m) of the bite on the road. */
export const BITE_RADIUS = 2.9;
const REX_WARN = 1.5;
const REX_ACTIVE = 1.0;

export class Rex implements Hazard {
  readonly kind = 'rex' as const;
  readonly s: number;
  readonly halfLength = 3;
  /** +1: it stands to the right of the road, -1: to the left. */
  readonly side: 1 | -1;
  /** Where its hips are, and where the jaws land (metres right of the road centre). */
  readonly stand: number;
  readonly target: number;
  private readonly period: number;
  private readonly phase: number;
  private readonly a: Anchor;
  private readonly ground: CrossSection;

  constructor(readonly id: number, def: RexDef, track: Track) {
    this.s = track.sAt(def.at);
    this.side = def.side ?? 1;
    this.period = def.period;
    this.phase = def.phase ?? 0;
    this.stand = this.side * (track.def.width / 2 + track.def.offroadWidth + 7.5);
    this.target = this.side * (def.reach ?? 0.42) * (track.def.width / 2);
    this.a = anchorAt(track, this.s);
    this.ground = new CrossSection(track, this.a, Math.ceil(Math.abs(this.stand) + 8));
  }

  /** 0 = standing, -1 = reared up (the roar), 1 = jaws on the road. */
  strike(time: number): number {
    const c = cyclePose(time, this.period, this.phase, REX_WARN, REX_ACTIVE);
    if (c.phase === 'warn') return -ease(c.t / 0.45) * (c.t < 0.82 ? 1 : 1 - (c.t - 0.82) / 0.18);
    if (c.phase === 'active') return c.t < 0.16 ? ease(c.t / 0.16) : c.t < 0.55 ? 1 : 1 - ease((c.t - 0.55) / 0.45);
    return 0;
  }

  pose(time: number): HazardPose {
    const c = cyclePose(time, this.period, this.phase, REX_WARN, REX_ACTIVE);
    const { a, target, stand } = this;
    return {
      phase: c.phase, t: c.t, strike: this.strike(time), side: this.side,
      x: a.x + a.rx * target, y: this.ground.at(target), z: a.z + a.rz * target,
      standX: a.x + a.rx * stand, standY: this.ground.at(stand), standZ: a.z + a.rz * stand,
      // It faces the road.
      yaw: Math.atan2(-a.rx * this.side, -a.rz * this.side), radius: BITE_RADIUS,
    };
  }

  affect(k: KartState, time: number, _dt: number, c: KartConfig): 'hit' | 'push' | null {
    if (untouchable(k) || k.invulnTime > 0) return null;
    if (this.strike(time) < 0.75) return null;
    const x = this.a.x + this.a.rx * this.target;
    const z = this.a.z + this.a.rz * this.target;
    const y = this.ground.at(this.target);
    if (k.pos.y > y + 3.5 || k.pos.y < y - 3) return null;
    if (Math.hypot(k.pos.x - x, k.pos.z - z) > BITE_RADIUS + KART_REACH * 0.6) return null;
    spinOut(k, c);
    // Tossed towards the far side of the road, not into its feet.
    k.vel.x -= this.a.rx * this.side * 6;
    k.vel.z -= this.a.rz * this.side * 6;
    k.vel.y = 7;
    k.grounded = false;
    return 'hit';
  }

  danger(_s: number, d: number, time: number, ahead: number): number {
    if (Math.abs(d - this.target) > BITE_RADIUS + KART_REACH + 0.8) return 0;
    for (const dt of [-0.35, -0.1, 0.15, 0.4]) if (this.strike(time + ahead + dt) > 0.5) return 1;
    return 0;
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Herd
// ---------------------------------------------------------------------------------------------------------------

const RUNNER_RADIUS = 0.75;
const RUNNER_HEIGHT = 2.2;
const RUN_SPEED = 10.5;

export interface Runner { x: number; y: number; z: number; lat: number; dirX: number; dirZ: number; run: number; hidden: boolean }

export class Herd implements Hazard {
  readonly kind = 'herd' as const;
  readonly s: number;
  readonly halfLength = 8;
  readonly count: number;
  private readonly period: number;
  private readonly phase: number;
  /** They run from +reach to -reach and wait out of sight in the ferns in between (m). */
  private readonly reach: number;
  private readonly a: Anchor;
  private readonly ground: CrossSection;
  private readonly slots: { ds: number; delay: number }[];

  constructor(readonly id: number, def: HerdDef, track: Track) {
    this.s = track.sAt(def.at);
    this.period = def.period;
    this.phase = def.phase ?? 0;
    this.count = def.count ?? 6;
    this.reach = track.def.width / 2 + track.def.offroadWidth + 14;
    this.a = anchorAt(track, this.s);
    this.ground = new CrossSection(track, this.a, Math.ceil(this.reach + 3));
    // A loose arrowhead: the leader in the middle, the others behind and to the sides. Always leaves a gap to dart through.
    this.slots = Array.from({ length: this.count }, (_, i) => {
      const wing = Math.ceil(i / 2) * (i % 2 ? 1 : -1);
      return { ds: wing * 2.7 + Math.sin(i * 12.9) * 0.6, delay: Math.abs(wing) * 0.3 + (i % 3) * 0.12 };
    });
  }

  runners(time: number): Runner[] {
    const u = wrap(time - this.phase, this.period);
    const dir = Math.floor((time - this.phase) / this.period) % 2 === 0 ? 1 : -1; // there and back again
    const { a } = this;
    return this.slots.map(({ ds, delay }) => {
      const run = Math.max(0, u - delay) * RUN_SPEED;
      const hidden = run <= 0 || run >= this.reach * 2;
      const lat = dir * (Math.min(run, this.reach * 2) - this.reach);
      return { x: a.x + a.rx * lat + a.tx * ds, y: this.ground.at(lat), z: a.z + a.rz * lat + a.tz * ds, lat, dirX: a.rx * dir, dirZ: a.rz * dir, run, hidden };
    });
  }

  pose(time: number): HazardPose {
    const u = wrap(time - this.phase, this.period);
    const crossing = u * RUN_SPEED > this.reach - 13 && u * RUN_SPEED < this.reach + 18;
    // The last second before they set off is the warning (chirping in the ferns).
    const warn = !crossing && (u > this.period - 1 || u * RUN_SPEED <= this.reach - 13);
    return { phase: crossing ? 'active' : warn ? 'warn' : 'idle', t: 0, x: this.a.x, y: this.a.y, z: this.a.z };
  }

  affect(k: KartState, time: number, _dt: number, _c: KartConfig): 'hit' | 'push' | null {
    if (untouchable(k)) return null;
    if (Math.hypot(k.pos.x - this.a.x, k.pos.z - this.a.z) > this.reach + 12) return null;
    for (const r of this.runners(time)) {
      if (r.hidden || k.pos.y > r.y + RUNNER_HEIGHT || k.pos.y < r.y - 3) continue;
      const hit = bounceOff(k, r.x, r.z, RUNNER_RADIUS + KART_REACH, r.dirX * RUN_SPEED, r.dirZ * RUN_SPEED, 0.25, 1);
      if (hit) return hit;
    }
    return null;
  }

  danger(_s: number, d: number, time: number, ahead: number): number {
    for (const dt of [-0.25, 0, 0.25]) {
      for (const r of this.runners(time + ahead + dt)) if (!r.hidden && Math.abs(r.lat - d) < RUNNER_RADIUS + KART_REACH + 0.9) return 1;
    }
    return 0;
  }
}
