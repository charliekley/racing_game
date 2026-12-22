/**
 * Keeps the bodywork off the tyres. The body leans, pitches and bobs on its springs while the wheels stay on the road, so
 * without a limit the mudguards were pushed right through the tyres in every hard corner and landing. PURE math.
 */
import type * as THREE from 'three';
import type { KartModel } from '../kartModel';
import { GUARD_GAP } from './bodies';

/** The spot of the bodywork that comes down furthest: beside and above the outermost wheel. */
export interface GuardSpec {
  x: number;
  y: number;
  z: number;
  /** How far it may come down (m). */
  gap: number;
}

export function guardSpec(m: Pick<KartModel, 'style' | 'wheels' | 'wheelRadii'>): GuardSpec {
  const g: GuardSpec = { x: 0, y: 0, z: 0, gap: GUARD_GAP[m.style] };
  m.wheels.forEach((w, i) => {
    const p = w.parent!.position;
    g.x = Math.max(g.x, Math.abs(p.x) + 0.16); // the outer edge of the tyre
    g.y = Math.max(g.y, 2 * m.wheelRadii[i]);
    g.z = Math.max(g.z, Math.abs(p.z));
  });
  return g;
}

/** Most the body leans into its springs (rad); more would lift the inside mudguards to the driver's elbows. */
export const MAX_LEAN = 0.115;
/** The front wheels at full lock (rad). */
export const WHEEL_STEER = 0.45;

/**
 * Put the body group where its springs, lean and pitch say, with the tyres kept clear. `lean` and `pitch` are written here too.
 * The body rolls about a point at axle height, like a real one: rolling about the ground slid the springs sideways into the tyres.
 */
export function placeBody(body: THREE.Object3D, g: GuardSpec, lean: number, pitch: number, bob: number): void {
  // Squash and stretch (volume-preserving): taller when the body is stretching up, wider when compressed.
  const sq = bob * 0.75;
  body.rotation.z = lean;
  body.rotation.x = pitch;
  body.scale.set(1 - sq * 0.5, 1 + sq, 1 - sq * 0.5);
  const axle = g.y * 0.6;
  body.position.set(Math.sin(lean) * axle, bob + guardLift(g, lean, pitch, bob, 1 + sq), -Math.sin(pitch) * axle);
}

/**
 * How much to raise the body (m) so that its lowest corner stops above the tyre. `lean` and `pitch` are the body's rotation
 * (rad), `bob` its spring offset and `stretch` its vertical scale. In a corner this reads as the kart lifting its inside
 * wheels' bodywork instead of dropping the outside.
 */
export function guardLift(g: GuardSpec, lean: number, pitch: number, bob: number, stretch: number): number {
  const drop = Math.sin(Math.abs(lean)) * g.x + Math.sin(Math.abs(pitch)) * g.z - bob - (stretch - 1) * g.y;
  // A soft corner (instead of max(0, drop - gap)), so the body eases onto the stop and never hits it with a jerk.
  const k = 0.015;
  const over = drop - g.gap + k;
  return over <= 0 ? 0 : over < 2 * k ? (over * over) / (4 * k) : over - k;
}
