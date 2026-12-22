/**
 * Clipping over time: plays every driver animation (motionScripts.ts) with all 12 characters in all 4 karts and measures how
 * deep the pieces go into each other in every sampled frame (motionCheck.ts). clearance.test.ts checks a few held poses; this
 * one checks the way in between, where most of the clipping used to be.
 *
 * If it fails, the message names the kart, the driver, the animation, the moment and the two parts. Fix the animation
 * (jump higher before turning, swing the arm wider...) rather than raising a limit.
 */
import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { CHARACTERS } from '../../shared/characters';
import { KART_STYLES, buildKartModel } from '../kartModel';
import { MAX_LEAN, WHEEL_STEER, guardLift, guardSpec, placeBody } from './bodyMotion';
import { DriverRig, IDLE_INPUT } from './driverRig';
import { checkMotion, checkWheels } from './motionCheck';
import { Solid, type TriMesh } from './solid';

/** Allowed overlap (m). 2.5 cm on a 1.5 m tall toy is "touching". */
const VISIBLE = 0.025;
/** Contacts that are hidden or soft may go deeper: hips and feet wedge into the seat and cockpit, a forearm rests on a belly. */
const LIMITS: Record<string, number> = {
  'torso / hull': 0.065,
  'torso / seat': 0.05,
  'arm / torso': 0.045,
  'tail / hull': 0.035,
};

describe('depth measuring (the tool itself)', () => {
  const ball = (r: number): TriMesh => {
    const g = new THREE.SphereGeometry(r, 24, 16);
    return { pos: g.getAttribute('position').array as Float32Array, index: g.index!.array };
  };
  it('knows how deep a point is, also right in the middle', () => {
    const s = new Solid([ball(0.3)]);
    expect(s.depthAt(0, 0, 0)).toBeGreaterThan(0.26); // (the old nearest-surface check saw nothing here)
    expect(s.depthAt(0, 0, 0)).toBeLessThan(0.33);
    expect(s.depthAt(0.2, 0, 0)).toBeCloseTo(0.1, 1);
    expect(s.depthAt(0.35, 0, 0)).toBe(0);
  });
});

describe('no clipping in any driver animation', () => {
  KART_STYLES.forEach((style, s) => {
    it(`${style.name}: all 12 drivers, all animations`, () => {
      vi.spyOn(Math, 'random').mockReturnValue(0.5); // the rig's rhythm starts at a random point: keep it repeatable
      const bad: string[] = [];
      CHARACTERS.forEach((c, i) => {
        for (const x of checkMotion(s, i, { fps: 20 })) {
          if (x.depth > (LIMITS[x.pair] ?? VISIBLE)) bad.push(`${style.id} / ${c.name}, "${x.script}" at ${x.t.toFixed(2)} s: ${x.pair} ${(x.depth * 100).toFixed(1)} cm at (${x.at.map((v) => v.toFixed(2)).join(', ')})`);
        }
      });
      vi.restoreAllMocks();
      expect(bad, bad.join('\n')).toEqual([]);
    }, 180000);
  });
});

describe('bodywork and tyres', () => {
  it.each(KART_STYLES.map((s, i) => [s.name, i] as const))('%s: mudguards and side pods stay off the tyres at the worst lean, pitch and dip', (_name, s) => {
    for (const lean of [-MAX_LEAN, 0, MAX_LEAN]) {
      for (const [pitch, bob] of [[0, 0], [0, -0.07], [0.05, -0.07], [-0.085, -0.07]]) {
        for (const steer of [-1, 1]) {
          const r = checkWheels(s, (m) => {
            placeBody(m.body, guardSpec(m), lean, pitch, bob);
            m.frontPivots.forEach((p) => (p.rotation.y = -steer * WHEEL_STEER));
          });
          expect(r.depth, `lean ${lean}, pitch ${pitch}, bob ${bob}, steer ${steer}: wheel ${r.wheel}`).toBeLessThan(0.045);
        }
      }
    }
  }, 60000);

  it('leaves the springs alone until a guard comes close, then holds the body up without a jump', () => {
    const g = { x: 0.8, y: 0.6, z: 0.8, gap: 0.06 };
    expect(guardLift(g, 0, 0, 0, 1)).toBe(0);
    let last = 0;
    for (let bob = 0; bob > -0.2; bob -= 0.001) {
      const l = guardLift(g, 0, 0, bob, 1);
      expect(l - last).toBeGreaterThanOrEqual(0);
      expect(l - last).toBeLessThan(0.0015);
      last = l;
    }
  });
});

describe('driver rig', () => {
  it('always comes back to the same sitting pose after a trick, also when the kart lands early', () => {
    const m = buildKartModel('#888888', 0, 0, 'mid');
    const rig = new DriverRig(m);
    const run = (secs: number, inp = {}) => {
      for (let t = 0; t < secs; t += 1 / 60) rig.update(1 / 60, { ...IDLE_INPUT, ...inp });
    };
    run(2);
    const y = m.driver.position.y;
    run(0.3, { trick: 0, airborne: true });
    expect(m.driver.position.y).toBeGreaterThan(y + 0.2); // really out of the seat
    run(3);
    expect(m.driver.position.y).toBeCloseTo(y, 3);
    expect(Math.sin(m.driver.rotation.y)).toBeCloseTo(0, 5);
  });

  it('a throw moves one hand and gives it back to the wheel', () => {
    const m = buildKartModel('#888888', 0, 0, 'mid');
    const rig = new DriverRig(m);
    const inp = { ...IDLE_INPUT };
    for (let i = 0; i < 60; i++) rig.update(1 / 60, inp);
    const before = m.arms.map((a) => a.quaternion.clone());
    rig.throwItem();
    let far = 0;
    let other = 0;
    for (let i = 0; i < 90; i++) {
      rig.update(1 / 60, inp);
      far = Math.max(far, m.arms[0].quaternion.angleTo(before[0]));
      other = Math.max(other, m.arms[1].quaternion.angleTo(before[1]));
    }
    expect(far).toBeGreaterThan(0.6);
    expect(other).toBeLessThan(0.4);
    expect(m.arms[0].quaternion.angleTo(before[0])).toBeLessThan(0.02);
  });
});
