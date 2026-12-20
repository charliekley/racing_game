/** One fixed crosswise parking bay per hazard. The race clock drives
 * the mesh, collision box and bot prediction, even during the countdown. */
import type { CarDef } from '../../track/hazardTypes';
import type { KartConfig } from '../config';
import { spinOut, type KartState } from '../kart';
import type { Track } from '../track';
import { wrap } from './cycle';
import type { Hazard, HazardPose } from './types';

/** Car body (m): length along its way, width. */
export const CAR_SCALE = 1.42;
export const CAR_LENGTH = 4.4 * CAR_SCALE;
export const CAR_WIDTH = 2 * CAR_SCALE;
/** Kart "radius" added to the car's box for contact (m). */
const KART_REACH = 0.85;
/** Upward speed (m/s) of a kart flipped by a car, and the shove (m/s) along the car's direction. */
export const FLIP_POP = 7.5;
const SHOVE = 9;
/** Height of a car (m): a kart flying higher than this over its roof passes. */
const HEIGHT = 1.6 * CAR_SCALE;
// Seconds per crossing and amber warning before the wheels start rolling.
export const SWING = 1.65;
export const INDICATE = 1.25;

export interface CarState {
  /** Sideways position (m from the road centre, + = the race's right) and signed wheel travel. */
  lat: number;
  travel: number;
  velocity: number;
  visible: boolean;
  x: number;
  y: number;
  z: number;
  /** Unit direction it drives in (world x, z). */
  fx: number;
  fz: number;
  /** Main-route distance of the car (m). */
  s: number;
  /** Indicators: -1 = left, +1 = right (seen from the race line, i.e. towards the side it is moving to), 0 = off. */
  blink: number;
}

const smooth = (u: number) => {
  const v = Math.max(0, Math.min(1, u));
  return v * v * (3 - 2 * v);
};

export class Car implements Hazard {
  readonly kind = 'car' as const;
  readonly s: number;
  readonly halfLength = CAR_WIDTH / 2;
  readonly count = 1;
  readonly period: number;
  readonly lane: number;
  private readonly dir: 1 | -1;
  private readonly phase: number;
  private readonly bay;

  constructor(readonly id: number, def: CarDef, track: Track) {
    const start = track.sAt(def.from);
    const middle = start + track.deltaS(start, track.sAt(def.to)) / 2;
    this.bay = track.samples[track.pointAt(middle).index];
    this.s = this.bay.s;
    this.period = def.period;
    this.phase = def.phase ?? 0;
    this.dir = def.dir;
    this.lane = def.lane ?? 3.55;
    if (this.lane + CAR_LENGTH / 2 > this.bay.width / 2 || this.period / 2 <= SWING + INDICATE)
      throw new Error('Invalid parking bay');
  }

  private motion(time: number) {
    const half = this.period / 2;
    const t = wrap(time - this.phase, this.period);
    const side = t < half ? this.dir : -this.dir;
    const remaining = half - (t % half);
    const u = Math.max(0, 1 - remaining / SWING);
    return {
      lat: this.lane * side * (1 - 2 * smooth(u)),
      velocity: -side * 12 * this.lane * u * (1 - u) / SWING,
      blink: remaining < SWING + INDICATE ? -side : 0,
    };
  }

  cars(time: number): CarState[] {
    const a = this.motion(time);
    const p = this.bay;
    // Parallel-parked across the race line. Reverse out without turning the body.
    return [{ ...a, s: this.s, visible: true, x: p.x + p.rx * a.lat, z: p.z + p.rz * a.lat,
      y: p.y, fx: p.rx, fz: p.rz, travel: a.lat }];
  }

  pose(time: number): HazardPose {
    return { phase: 'active', t: wrap(time - this.phase, this.period) / this.period, cars: this.cars(time) };
  }

  affect(k: KartState, time: number, dt: number, c: KartConfig): 'hit' | 'push' | null {
    if (k.respawnTime > 0 || k.flight || k.rocketTime > 0 || k.starTime > 0) return null;
    for (const car of this.cars(time)) {
      if (!car.visible) continue;
      if (k.pos.y > car.y + HEIGHT || k.pos.y < car.y - 3) continue; // over its roof, or on another level
      // Kart in the car's frame: `along` its way, `side` across it.
      const dx = k.pos.x - car.x;
      const dz = k.pos.z - car.z;
      const along = dx * car.fx + dz * car.fz;
      const side = dx * -car.fz + dz * car.fx;
      const ha = CAR_LENGTH / 2 + KART_REACH;
      const hs = CAR_WIDTH / 2 + KART_REACH;
      if (Math.abs(along) >= ha || Math.abs(side) >= hs) continue;
      // Push the kart out through the nearest face.
      const outA = ha - Math.abs(along);
      const outS = hs - Math.abs(side);
      if (outA < outS) {
        const sg = along >= 0 ? 1 : -1;
        k.pos.x += car.fx * sg * outA;
        k.pos.z += car.fz * sg * outA;
      } else {
        const sg = side >= 0 ? 1 : -1;
        k.pos.x += -car.fz * sg * outS;
        k.pos.z += car.fx * sg * outS;
      }
      if (k.invulnTime > 0) {
        // Slide along the bumper instead of taking repeated hits at zero speed.
        if (outS <= outA) {
          const slip = (Math.abs(car.lat) > 1 ? -Math.sign(car.lat) : Math.sign(along || 1)) * 5 * dt;
          k.pos.x += car.fx * slip;
          k.pos.z += car.fz * slip;
        }
        return 'push';
      }
      // Flip: spin-out, a hop, and a shove towards the open lane. A stopped car
      // must not pin a recovering driver against the outer wall.
      const escape = Math.abs(car.lat) > 1 ? -Math.sign(car.lat) : Math.sign(car.velocity || along);
      spinOut(k, c);
      k.vel.x += car.fx * escape * SHOVE;
      k.vel.z += car.fz * escape * SHOVE;
      k.vel.y = FLIP_POP;
      k.grounded = false;
      return 'hit';
    }
    return null;
  }

  danger(_s: number, d: number, time: number, arrive = 0): number {
    // Reserve turning room for the kart to cut the inside of the bend.
    return Number(Math.abs(d - this.motion(time + arrive).lat) < CAR_LENGTH / 2 + KART_REACH + 2.75);
  }

  dangerFor(s: number, speed: number, d: number, time: number): number {
    // Clear the previous bay before aiming across the bend for the next one.
    const gap = this.s - s;
    const v = Math.max(speed, 8);
    if (gap < -this.halfLength - KART_REACH || gap > Math.min(31, v * 2.6)) return 0;
    const arrive = Math.max(0, gap / v);
    const margin = (this.halfLength + KART_REACH) / v;
    return Math.max(this.danger(s, d, time, Math.max(0, arrive - margin)),
      this.danger(s, d, time, arrive), this.danger(s, d, time, arrive + margin));
  }
}
