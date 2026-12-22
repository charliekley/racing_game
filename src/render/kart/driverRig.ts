/**
 * Driver animation. No skinning: the driver is a few rigid pieces (torso, head, two arms) and we only change the
 * transforms of those groups. Every frame `update` writes the whole pose from scratch, in layers:
 *
 *  - Driving: the steering wheel turns, the torso leans into corners, the head looks into the turn and lags behind
 *    a little (springs), boosts press the driver back into the seat, landings squash them.
 *  - Moves on top, each faded in and out by its own 0..1 amount so nothing ever snaps:
 *    trick (jump out of the seat, spin, drop back in), dizzy (spun out), cheer, sulk (bad finish), throw (an item).
 *  - Arms last, because they depend on everything else: each hand is either on the wheel rim or "free" (raised,
 *    flailing, on the chest), and swings between the two around the shoulder.
 *
 * Not poking through things is part of the design, and motion.test.ts measures it over every animation:
 *  - a driver only turns or flips once they are ABOVE the seat and the steering wheel;
 *  - raised arms open in a "V" beside the head, as steep as that species' head allows (ARM_RAISE);
 *  - elbows always point outward and down, away from the body.
 */
import { Suspension } from '../ride';
import * as THREE from 'three';
import { CHARACTERS } from '../../shared/characters';
import type { KartModel } from '../kartModel';
import { applyPickPose } from './driverPose';
import { ARM_LEN, ARM_RAISE } from './drivers';
import type { PickPose } from './pickAnim';

export interface DriverInput {
  /** -1..1, positive = turning right (same sign as KartState.steer). */
  steer: number;
  /** Body roll in radians as applied to the kart body (positive = whatever KartView rolls the body by). */
  bodyRoll: number;
  /** Forward acceleration, roughly -1..1 (positive = speeding up). */
  accel: number;
  /** 0..1 fraction of top speed. */
  speed01: number;
  /** -1 left, 0 none, 1 right. */
  drift: number;
  boosting: boolean;
  airborne: boolean;
  /** >= 0 while a trick is on; the rig times the flourish itself and always finishes it, also when the kart lands early. */
  trick: number;
  /** Spun out after a hit. */
  spun: boolean;
  /** Race finished (celebrate). */
  celebrate: boolean;
  /** Race finished badly: slump over the wheel. */
  sulk: boolean;
  /** 0..1 how far the driver is turned to look over their shoulder (see HeadLook in expression.ts), and which one: +1 left, -1 right. */
  look: number;
  lookSide: number;
}

export const IDLE_INPUT: Readonly<DriverInput> = Object.freeze({
  steer: 0, bodyRoll: 0, accel: 0, speed01: 0, drift: 0, boosting: false, airborne: false, trick: -1, spun: false, celebrate: false, sulk: false, look: 0, lookSide: 1,
});

/** How far (radians) the head and torso turn at full "look over the shoulder" (head is relative to the torso). */
const LOOK_HEAD_YAW = 2.0;
const LOOK_TORSO_YAW = 0.34; // small: both hands stay on the wheel, and the hips are wedged in the seat
/** The steering wheel at full lock (rad). */
const WHEEL_LOCK = 1.0;
/** The trick flourish: seconds, and how high (m) the driver jumps: feet and tail must clear the steering wheel. */
export const TRICK_TIME = 0.72;
const TRICK_LIFT = 0.46;
/** The item throw, start to finish (s). */
const THROW_TIME = 0.5;
/** The arm is one rigid piece with a bent elbow; it may stretch this much (toy-like, but any longer looks like rubber). */
const REACH_MIN = 0.6;
const REACH_MAX = 1.6;
/** Free arms never hang lower than this (rad above level): the Mudlark's side bars and the bathtub's rim are just below. */
const LOWEST = 0.12;
/** Length of a raised arm, relative to ARM_LEN. */
const FREE_REACH = 1.15;

const _Z = new THREE.Vector3();
const _X = new THREE.Vector3();
const _Y = new THREE.Vector3();
const _hand = new THREE.Vector3();
const _free = new THREE.Vector3();
const _toTorso = new THREE.Matrix4();
const _basis = new THREE.Matrix4();

/** Smoothly chase a target value (frame-rate independent). */
const chase = (cur: number, target: number, dt: number, tau: number) => cur + (target - cur) * (1 - Math.exp(-dt / tau));
/** Smooth 0 -> 1 while x goes from a to b. */
const ramp = (x: number, a: number, b: number) => {
  const u = x <= a ? 0 : x >= b ? 1 : (x - a) / (b - a);
  return u * u * (3 - 2 * u);
};

export class DriverRig {
  private steer = 0;
  private roll = 0;
  private drift = 0;
  private pitch = 0;
  private lookYaw = 0;
  /** 0..1: is there room to look over the shoulder (arms down)? */
  private lookRoom = 1;
  private boostLean = 0;
  private landing = new Suspension(220, 16);
  /** The head is heavy: these springs make it lag behind sudden moves and settle (pitch, roll). */
  private nod = new Suspension(150, 11);
  private tilt = new Suspension(130, 10);
  private wasAirborne = false;
  private t = Math.random() * 10;

  // Moves: how strongly each is mixed in (0..1), and how long it has been going (s).
  private cheer = 0;
  private cheerT = 0;
  private dizzy = 0;
  private sulk = 0;
  private trickT = -1;
  private wasTrick = false;
  private throwT = -1;
  /** Which arm throws: 0 = the driver's right hand (their left hand keeps steering), 1 = the left. */
  private throwArm = 0;

  /** Per arm [0] and [1]: 0 = on the wheel, 1 = free; the angle (rad) above the shoulder line and toward the front. */
  private readonly free = [0, 0];
  private readonly up = [0, 0];
  private readonly front = [0, 0];
  /** 0..1: the free hands are on the chest instead of raised, and how far each is pulled back for a thump. */
  private chest = 0;
  private readonly thump = [0, 0];

  private readonly baseScale: number;
  private readonly baseY: number;
  private readonly baseZ: number;
  private readonly raiseUp: number;
  private readonly raiseFront: number;
  private readonly wheelCos: number;
  private readonly wheelSin: number;

  constructor(private readonly m: KartModel) {
    this.baseScale = m.driver.userData.scale ??= m.driver.scale.x;
    this.baseY = m.driver.userData.y ??= m.driver.position.y;
    // Short drivers sit further forward, or their arms would not reach the wheel.
    const z: number = (m.driver.userData.z ??= m.driver.position.z);
    this.baseZ = z + Math.max(0, 1 - this.baseScale) * 0.6;
    const raise = ARM_RAISE[CHARACTERS[m.character].look.species];
    this.raiseUp = (raise.up * Math.PI) / 180;
    this.raiseFront = (raise.front * Math.PI) / 180;
    this.wheelCos = Math.cos(m.wheelSpec.tilt);
    this.wheelSin = Math.sin(m.wheelSpec.tilt);
  }

  /** Give the driver a little vertical kick (hops, landings). `strength` ~0.5..1.5. */
  bump(strength: number): void {
    this.landing.velocity += strength * 9;
  }

  /** Play the "throw an item" gesture: wind up, fling, hand back on the wheel. Ignored while busy with something bigger. */
  throwItem(): void {
    if (this.throwT >= 0 || this.trickT >= 0 || this.dizzy > 0.2 || this.cheer > 0.2) return;
    this.throwT = 0;
    this.throwArm = this.steer > 0.3 ? 1 : 0; // the hand on the outside of the turn keeps hold of the wheel
  }

  update(dt: number, inp: DriverInput): void {
    const m = this.m;
    this.t += dt;
    const t = this.t;

    // Smoothed inputs.
    const steer0 = this.steer;
    this.steer = chase(this.steer, inp.steer, dt, 0.07);
    this.roll = chase(this.roll, inp.bodyRoll, dt, 0.1);
    this.drift = chase(this.drift, inp.drift, dt, 0.09);
    this.pitch = chase(this.pitch, -inp.accel, dt, 0.18);
    this.boostLean = chase(this.boostLean, inp.boosting ? 1 : 0, dt, 0.12);
    this.lookYaw = chase(this.lookYaw, -this.steer * 0.45 - this.drift * 0.35, dt, 0.09);
    if (inp.celebrate && this.cheer < 0.02) this.cheerT = 0; // always start a cheer with the crouch before the jump
    this.cheer = chase(this.cheer, inp.celebrate && !inp.sulk ? 1 : 0, dt, 0.1);
    this.cheerT += dt;
    this.dizzy = chase(this.dizzy, inp.spun ? 1 : 0, dt, inp.spun ? 0.07 : 0.16);
    this.sulk = chase(this.sulk, inp.sulk ? 1 : 0, dt, 0.35);

    // Springs. Touching down compresses the driver and the head nods; taking off stretches them.
    if (this.wasAirborne && !inp.airborne) {
      this.landing.velocity -= 7;
      this.nod.velocity += 2.2;
    }
    if (!this.wasAirborne && inp.airborne) this.landing.velocity += 3;
    this.wasAirborne = inp.airborne;
    this.tilt.velocity += (this.steer - steer0) * 1.5; // yanking the wheel throws the head to the outside
    this.landing.advance(dt);
    this.nod.advance(dt);
    this.tilt.advance(dt);
    const nod = THREE.MathUtils.clamp(this.nod.height, -0.16, 0.12);
    const tilt = THREE.MathUtils.clamp(this.tilt.height, -0.14, 0.14);
    let sq = THREE.MathUtils.clamp(this.landing.height, -0.5, 0.6) * 0.16;

    // --- The trick: a jump out of the seat with a full spin. The rig keeps its own clock, so a flourish that has
    // begun always ends back in the seat; if the kart lands first it just hurries up.
    const wantTrick = inp.trick >= 0;
    if (wantTrick && !this.wasTrick && this.trickT < 0) this.trickT = 0;
    this.wasTrick = wantTrick;
    let lift = 0;
    let spin = 0;
    let inTrick = 0;
    if (this.trickT >= 0) {
      this.trickT += (dt / TRICK_TIME) * (inp.airborne ? 1 : 1.7);
      const u = this.trickT;
      if (u >= 1) {
        this.trickT = -1;
        this.landing.velocity -= 5; // plop: back in the seat
        this.nod.velocity += 1.6;
      } else {
        // Up fast, turn while high, down again. The turn starts once the feet have cleared the wheel.
        lift = TRICK_LIFT * ramp(u, 0, 0.24) * (1 - ramp(u, 0.76, 1));
        spin = Math.PI * 2 * ramp(u, 0.17, 0.8);
        sq += 0.1 * ramp(u, 0, 0.12) * (1 - ramp(u, 0.2, 0.45)) - 0.05 * ramp(u, 0.4, 0.6) * (1 - ramp(u, 0.75, 0.95));
        inTrick = ramp(u, 0, 0.14) * (1 - ramp(u, 0.82, 1));
      }
    }

    // --- Rhythms of the longer moves.
    const cheer = this.cheer;
    const beat = this.cheerT * 6.6; // rad/s: about two bounces a second
    const sway = Math.sin(beat);
    const bounce = Math.abs(sway);
    lift += cheer * 0.085 * bounce;
    sq += cheer * (0.1 * bounce - 0.055);
    const dizzy = this.dizzy;
    const daze = t * 7.5; // the dizzy driver's body circles; the head follows a quarter turn later
    const sulk = this.sulk;
    sq -= sulk * (0.05 + 0.02 * Math.sin(t * 2.4)); // a deep sigh

    // --- The throw.
    let windUp = 0;
    let fling = 0;
    if (this.throwT >= 0) {
      this.throwT += dt / THROW_TIME;
      if (this.throwT >= 1) this.throwT = -1;
      else {
        windUp = ramp(this.throwT, 0, 0.32) * (1 - ramp(this.throwT, 0.36, 0.52));
        fling = ramp(this.throwT, 0.36, 0.52) * (1 - ramp(this.throwT, 0.62, 1));
      }
    }
    const throwSide = this.throwArm === 0 ? -1 : 1;

    // --- Steering wheel and body.
    m.steeringWheel.rotation.z = this.steer * WHEEL_LOCK;
    const torso = m.torso;
    // A glance over the shoulder waits until the arms are down again (a long snout would sweep right through them).
    const busy = Math.max(inTrick, dizzy, cheer, this.throwT >= 0 ? 0.5 : 0);
    this.lookRoom = busy > 0.15 ? 0 : chase(this.lookRoom, 1, dt, 0.12);
    const lk = inp.look * this.lookRoom;
    const side = inp.lookSide;
    const lean = (-this.roll * 1.35 - this.drift * 0.05 - this.steer * 0.05) * m.leanScale;
    torso.rotation.z = lean + cheer * sway * 0.07 + dizzy * Math.sin(daze) * 0.1;
    torso.rotation.x = this.pitch * 0.07 - this.boostLean * 0.05 + dizzy * (0.04 + Math.cos(daze) * 0.06) + sulk * 0.02 - windUp * 0.04 + fling * 0.05;
    torso.rotation.y = side * lk * LOOK_TORSO_YAW * m.twistScale * (1 - 0.6 * Math.abs(this.steer)) + throwSide * (windUp * 0.1 - fling * 0.05) * m.twistScale;

    // Heads look into the turn, tilt a little and lag behind. `look` (0..1, eased by HeadLook) blends that into a glance
    // over the shoulder: the head turns most of the way round, so the face shows to the chase camera.
    const head = m.head;
    head.rotation.y = this.lookYaw * (1 - lk) + side * lk * LOOK_HEAD_YAW + sulk * Math.sin(t * 2.1) * 0.22;
    head.rotation.z = (tilt - lean * 0.5) * (1 - lk) - side * lk * 0.1 - cheer * sway * 0.11 + dizzy * Math.sin(daze - 1.2) * 0.2;
    head.rotation.x = nod - this.pitch * 0.05 - this.boostLean * 0.06 * (1 - lk) + lk * 0.06 - cheer * 0.08 + dizzy * Math.cos(daze - 1.2) * 0.1 + sulk * 0.07 + fling * 0.05 - windUp * 0.05;

    // The whole driver. Squash and stretch about the hip (volume-preserving-ish).
    const s = this.baseScale;
    const driver = m.driver;
    driver.scale.set(s * (1 - sq * 0.6), s * (1 + sq), s * (1 - sq * 0.6));
    driver.position.y = this.baseY + lift;
    driver.position.z = this.baseZ;
    driver.rotation.set(0, spin, 0);

    // --- Arms: decide where each hand wants to be, then aim.
    this.chest = 0;
    for (let i = 0; i < 2; i++) {
      const sd = i === 0 ? -1 : 1;
      let free = Math.max(cheer, dizzy * 0.9, inTrick);
      // Cheering pumps the arms in turn; in a trick they swing out level and snap up into the V; dizzy arms flap about limply.
      let drop = cheer * 0.24 * (1 - sd * sway);
      if (this.trickT >= 0) drop = Math.max(drop, 0.6 * (1 - ramp(this.trickT, 0.45, 0.72)));
      drop += dizzy * (0.5 + 0.38 * Math.sin(daze * 1.3 + i * 2.2));
      let up = Math.max(LOWEST, this.raiseUp - drop);
      let front = this.raiseFront;
      if (i === this.throwArm && this.throwT >= 0) {
        // Wind up beside the head, then fling forward and let the arm follow through before it goes back.
        free = Math.max(free, ramp(this.throwT, 0, 0.2) * (1 - ramp(this.throwT, 0.72, 1)));
        up = this.raiseUp - fling * 0.25;
        front = this.raiseFront - windUp * 0.35 + ramp(this.throwT, 0.36, 0.52) * (1.15 - this.raiseFront);
      }
      this.free[i] = free;
      this.up[i] = up;
      this.front[i] = front;
      this.thump[i] = 0;
    }
    this.aimArms();
  }

  /**
   * Put a pick-animation pose on top of the sitting pose `update` has just written (see applyPickPose), arms included.
   *  - breath: small idle squash, sway: small idle torso roll (rad)
   *  - lookOffset: how far the turntable is turned away from the camera
   */
  applyPick(p: PickPose, breath: number, sway: number, lookOffset: number): void {
    applyPickPose(this.m, p, breath, sway, lookOffset);
    for (let i = 0; i < 2; i++) {
      const sd = i === 0 ? -1 : 1;
      if (p.armsUp > this.free[i]) {
        this.free[i] = p.armsUp;
        this.up[i] = Math.max(LOWEST, this.raiseUp - p.armDrop - Math.max(0, sd * p.armSwing));
        this.front[i] = this.raiseFront + p.armFront;
      }
      this.thump[i] = Math.max(0, -sd * p.armSwing);
    }
    this.chest = p.chest;
    this.aimArms(); // the body has moved: the hands must find the wheel again
  }

  /** Point each arm from its shoulder at its hand, elbow outward and down. */
  private aimArms(): void {
    const m = this.m;
    const spec = m.wheelSpec;
    // Body space -> torso space (the wheel belongs to the kart, the arms to the torso).
    m.driver.updateMatrix();
    m.torso.updateMatrix();
    _toTorso.multiplyMatrices(m.driver.matrix, m.torso.matrix).invert();
    const turn = m.steeringWheel.rotation.z;
    for (let i = 0; i < 2; i++) {
      const arm = m.arms[i];
      const sd = i === 0 ? -1 : 1;
      // The grip: about 9 and 3 o'clock on the rim, turned with the wheel, on its tilted plane.
      const a = turn + (i === 0 ? Math.PI - 0.3 : 0.3);
      const y = Math.sin(a) * spec.handRadius;
      _hand.set(spec.pos.x + Math.cos(a) * spec.handRadius, spec.pos.y + y * this.wheelCos, spec.pos.z + y * this.wheelSin);
      _hand.applyMatrix4(_toTorso).sub(arm.position);
      let dist = _hand.length();
      _Z.copy(_hand).divideScalar(Math.max(1e-4, dist));

      const free = this.free[i];
      if (free > 0.001) {
        const c = Math.cos(this.up[i]);
        _free.set(sd * c * Math.cos(this.front[i]), Math.sin(this.up[i]), c * Math.sin(this.front[i]));
        // Swing around the shoulder, not in a straight line: that would cut through the head.
        _Z.lerp(_free, free).normalize();
        dist += (FREE_REACH * ARM_LEN - dist) * free;
      }
      if (this.chest > 0.001) {
        const out = this.thump[i];
        _free.set(sd * (-0.05 + out * 0.4), -0.08 + out * 0.12, 0.3 + out * 0.06);
        const len = _free.length();
        _Z.lerp(_free.divideScalar(len), this.chest).normalize();
        dist += (len - dist) * this.chest;
      }

      // Build the rotation from the aim direction and where the elbow should go (the arm piece bends toward its local +X).
      _X.set(sd * 0.8, -0.6, 0);
      _X.addScaledVector(_Z, -_X.dot(_Z)).normalize().multiplyScalar(sd);
      _Y.crossVectors(_Z, _X);
      arm.quaternion.setFromRotationMatrix(_basis.makeBasis(_X, _Y, _Z));
      arm.scale.set(sd, 1, THREE.MathUtils.clamp(dist / ARM_LEN, REACH_MIN, REACH_MAX));
    }
  }
}
