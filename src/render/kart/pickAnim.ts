/**
 * The "I pick you" animations: when a player confirms a character on the selection screen, the driver plays a
 * short signature move (about 1.5 s), different for every species. PURE TypeScript (no Three.js, no DOM), so the
 * curves can be unit tested.
 *
 * How it works: `pickPose(species, t)` returns a POSE for the driver `t` seconds after the pick started: a handful
 * of small numbers (how high the driver hops, how far the head turns, how squashed the body is...). The selection
 * stage (selectStage.ts) adds that pose on top of the normal sitting pose every frame, and starts the matching
 * facial expressions (`PICK_FACES`, the morph-target faces from expression.ts) at the right moments.
 *
 * Rules every move follows (and the tests check):
 *  - anticipation, action, settle: a small move the other way first, then the big one, then a wobble that dies out;
 *  - no turning in the seat: whole-body turns and flips only happen while `lift` holds the driver above the seat and
 *    the steering wheel (motion.test.ts plays every move on every kart and measures that nothing pokes through);
 *  - at t = 0 and from t = duration on, the pose is exactly NEUTRAL (all zeros), so a move never leaves the
 *    driver in a strange pose and can be chained with the idle animation;
 *  - angles that spin a full turn end at 0 right after finishing the turn (a full turn looks identical to none).
 *
 * Conventions: rotation about X is positive when the top leans FORWARD (toward the camera), `squash` > 0 makes the
 * driver taller and thinner, < 0 squat and wide. Lengths are in metres of driver space (before the driver's own
 * scale), angles in radians.
 */
import type { Species } from './drivers';
import type { Expression } from './expression';

export interface PickPose {
  /** Driver lifted off the seat (m). */
  lift: number;
  /** Whole-driver spin about the vertical axis. */
  yaw: number;
  /** Whole-driver flip about the sideways axis (forward flip is positive). */
  pitch: number;
  /** Whole-driver tilt about the forward axis. */
  roll: number;
  /** Stretch (+) or squat (-): scale Y = 1 + squash, X and Z = 1 - squash / 2. */
  squash: number;
  headYaw: number;
  headPitch: number;
  headRoll: number;
  torsoYaw: number;
  torsoPitch: number;
  torsoRoll: number;
  /** 0..1: hands off the wheel and arms raised in a "V" beside the head (how steep depends on the head, see ARM_RAISE). */
  armsUp: number;
  /** Lowers the raised arms by this much (rad): about 0.6 = straight out sideways; swing it to flap. */
  armDrop: number;
  /** Lowers one arm only (rad): > 0 the driver's left, < 0 the right. With `chest`: which hand is pulled back for a thump. */
  armSwing: number;
  /** Swings the raised arms toward the front (rad). */
  armFront: number;
  /** 0..1: hands on the chest instead. */
  chest: number;
  /** 0..1: extra eye closing on top of the normal blinks (a wink or a long blink). */
  blink: number;
  /** 0..1: a pulse of stage light (LED flash, stomp flash). */
  flash: number;
  /** 0..1: how hard the stage shakes (stomps). */
  shake: number;
}

export const NEUTRAL_PICK: Readonly<PickPose> = Object.freeze({
  lift: 0, yaw: 0, pitch: 0, roll: 0, squash: 0,
  headYaw: 0, headPitch: 0, headRoll: 0,
  torsoYaw: 0, torsoPitch: 0, torsoRoll: 0,
  armsUp: 0, armDrop: 0, armSwing: 0, armFront: 0, chest: 0, blink: 0, flash: 0, shake: 0,
});

/** Every move lasts this long (s). */
export const PICK_DURATION = 1.5;

/** A facial expression to start `at` seconds into the move (see `Reaction` in expression.ts). */
export interface PickFace {
  at: number;
  expr: Expression;
  /** Seconds the face is held before it fades. */
  hold: number;
}

/** Faces for each move. They are plain data: the stage calls `facesDue` every frame. */
export const PICK_FACES: Record<Species, readonly PickFace[]> = {
  frog: [{ at: 0.2, expr: 'shocked', hold: 0.45 }, { at: 0.65, expr: 'happy', hold: 1.2 }],
  robot: [{ at: 0.05, expr: 'happy', hold: 0.8 }, { at: 0.95, expr: 'celebrate', hold: 1.2 }],
  chick: [{ at: 0.15, expr: 'happy', hold: 0.5 }, { at: 0.55, expr: 'celebrate', hold: 1.2 }],
  bear: [{ at: 0.05, expr: 'gritted', hold: 0.7 }, { at: 0.8, expr: 'angry', hold: 0.8 }],
  astronaut: [{ at: 0.1, expr: 'happy', hold: 1.6 }],
  cat: [{ at: 0.15, expr: 'shocked', hold: 0.55 }, { at: 0.85, expr: 'smug', hold: 1.2 }],
  fox: [{ at: 0.1, expr: 'happy', hold: 0.8 }, { at: 0.95, expr: 'smug', hold: 1.2 }],
  dino: [{ at: 0.05, expr: 'angry', hold: 0.9 }, { at: 1.0, expr: 'celebrate', hold: 1.2 }],
  penguin: [{ at: 0.1, expr: 'happy', hold: 0.9 }, { at: 0.95, expr: 'celebrate', hold: 1.2 }],
  owl: [{ at: 0.05, expr: 'shocked', hold: 0.6 }, { at: 1.0, expr: 'smug', hold: 1.3 }],
  rhino: [{ at: 0.05, expr: 'angry', hold: 0.6 }, { at: 0.66, expr: 'gritted', hold: 0.3 }, { at: 0.96, expr: 'celebrate', hold: 0.9 }],
  elephant: [{ at: 0.1, expr: 'happy', hold: 0.6 }, { at: 0.55, expr: 'shocked', hold: 0.7 }, { at: 1.15, expr: 'celebrate', hold: 1.0 }],
};

/** The faces that start in the time window (t0, t1] (so a frame never misses one or fires it twice). */
export function facesDue(species: Species, t0: number, t1: number): PickFace[] {
  return PICK_FACES[species].filter((f) => f.at > t0 && f.at <= t1);
}

// ---------------------------------------------------------------------------
// Little curve helpers (all return exactly 0 outside their window, so poses end neutral)
// ---------------------------------------------------------------------------

const TAU = Math.PI * 2;
const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
/** Smooth 0 -> 1 between a and b. */
const ramp = (t: number, a: number, b: number) => {
  const u = clamp01((t - a) / (b - a));
  return u * u * (3 - 2 * u);
};
/** One smooth bump: 0 before a, a half sine up to 1 in the middle, 0 again after b. */
const bump = (t: number, a: number, b: number) => (t <= a || t >= b ? 0 : Math.sin((Math.PI * (t - a)) / (b - a)));
/** Envelope: rises a -> b, holds 1 until c, falls c -> d. */
const env = (t: number, a: number, b: number, c: number, d: number) => ramp(t, a, b) * (1 - ramp(t, c, d));
/** Wiggle: a sine of `hz` cycles per second that only exists inside the envelope. */
const wiggle = (t: number, hz: number, a: number, b: number, c: number, d: number) => Math.sin(t * hz * TAU) * env(t, a, b, c, d);
/** A full turn from a to b (ends at 0 once done: a whole turn looks like none). */
const fullTurn = (t: number, a: number, b: number) => (t <= a || t >= b ? 0 : TAU * ramp(t, a, b));

/**
 * What a soft body does after a thud at time `a`: squash, spring back, die out. Starts at 0, first dips to about -1, and is gone
 * well before the move ends.
 */
const thud = (t: number, a: number) => {
  const x = t - a;
  return x <= 0 ? 0 : -1.5 * Math.sin(x * 21) * Math.exp(-x * 9) * (1 - ramp(t, PICK_DURATION - 0.12, PICK_DURATION));
};
/** A jump's height 0..1: up at `a`, down at `b`, with some extra hang time at the top (`hang` 0 = a plain arc). */
const jump = (t: number, a: number, b: number, hang = 0.25) => {
  const s = bump(t, a, b);
  return s * (1 + hang) - hang * s * s * s;
};

/**
 * The driver's pose `t` seconds after the pick started. `out` is reused when given (no allocation per frame).
 * Returns NEUTRAL values for t <= 0 and t >= PICK_DURATION.
 */
export function pickPose(species: Species, t: number, out: PickPose = { ...NEUTRAL_PICK }): PickPose {
  Object.assign(out, NEUTRAL_PICK);
  if (!(t > 0) || t >= PICK_DURATION) return out;
  switch (species) {
    case 'frog': {
      // Tongue flick (the head snaps forward), a deep squat, then a big star jump with a springy landing.
      const hop = jump(t, 0.6, 1.15);
      out.headPitch = -0.1 * bump(t, 0.02, 0.18) + 0.2 * bump(t, 0.16, 0.42) - 0.1 * hop;
      out.torsoPitch = 0.08 * bump(t, 0.16, 0.42);
      out.squash = -0.2 * bump(t, 0.38, 0.66) + 0.14 * bump(t, 0.58, 0.85) + 0.13 * thud(t, 1.13);
      out.lift = 0.45 * hop;
      out.armsUp = env(t, 0.56, 0.72, 1.08, 1.3);
      out.armDrop = 0.7 * (1 - ramp(t, 0.66, 0.84)) + 0.5 * ramp(t, 0.98, 1.14);
      out.roll = 0.1 * bump(t, 0.6, 1.15);
      break;
    }
    case 'robot': {
      // The head winds up, spins a full turn and clicks into place while the arms do a stiff robot dance (LEDs blink).
      out.headYaw = -0.25 * bump(t, 0.0, 0.24) + fullTurn(t, 0.2, 0.95) + 0.16 * bump(t, 0.95, 1.12) - 0.07 * bump(t, 1.12, 1.25);
      out.flash = (0.5 + 0.5 * Math.sin(t * 36)) * env(t, 0.05, 0.15, 1.1, 1.35);
      // Stop-and-go: a sine squeezed into a near square wave.
      const tick = Math.tanh(2.6 * Math.sin(t * 2.6 * TAU)) * env(t, 0.2, 0.3, 1.05, 1.25);
      out.armsUp = env(t, 0.12, 0.3, 1.1, 1.32);
      out.armDrop = 0.3;
      out.armSwing = 0.55 * tick;
      out.torsoRoll = 0.07 * tick;
      out.lift = 0.05 * jump(t, 0.12, 0.42);
      out.squash = 0.05 * thud(t, 0.42) + 0.06 * thud(t, 1.12);
      break;
    }
    case 'chick': {
      // Crouch, then furious flapping that keeps the chick up in the air, wobbling, until it drops back down.
      const fly = jump(t, 0.2, 1.18, 0.45);
      const beat = Math.sin(t * 5.2 * TAU);
      const flap = env(t, 0.2, 0.3, 1.08, 1.2);
      out.squash = -0.15 * bump(t, 0, 0.28) + 0.09 * bump(t, 0.2, 0.5) + 0.02 * beat * flap + 0.14 * thud(t, 1.16);
      out.lift = 0.48 * fly + 0.035 * beat * flap * fly;
      out.armsUp = env(t, 0.12, 0.26, 1.14, 1.34);
      out.armDrop = 0.5 - 0.5 * beat * flap;
      out.roll = wiggle(t, 1.9, 0.3, 0.5, 0.95, 1.15) * 0.16;
      out.headRoll = wiggle(t, 1.9, 0.38, 0.55, 1.0, 1.2) * -0.12;
      out.headPitch = -0.08 * env(t, 0.25, 0.4, 0.95, 1.15);
      break;
    }
    case 'bear': {
      // Hands to the chest, two thumps (left, right), a deep breath, then a roar with the head back and the arms thrown out.
      const hit1 = bump(t, 0.2, 0.36);
      const hit2 = bump(t, 0.42, 0.58);
      out.chest = env(t, 0.04, 0.18, 0.64, 0.78);
      out.armSwing = 1.0 * (hit1 - hit2);
      out.squash = 0.05 * thud(t, 0.33) + 0.05 * thud(t, 0.55) + 0.05 * bump(t, 0.62, 0.84) + 0.08 * thud(t, 1.3);
      out.torsoRoll = 0.05 * (hit1 - hit2);
      const roar = env(t, 0.78, 0.9, 1.18, 1.38);
      out.torsoPitch = 0.05 * bump(t, 0.6, 0.86) - 0.05 * roar;
      out.headPitch = 0.12 * bump(t, 0.6, 0.86) - 0.3 * roar;
      out.headRoll = wiggle(t, 11, 0.86, 0.94, 1.12, 1.3) * 0.06;
      out.armsUp = env(t, 0.68, 0.88, 1.22, 1.42);
      out.armDrop = 0.7 * (1 - ramp(t, 0.78, 0.92));
      out.lift = 0.07 * jump(t, 0.76, 1.3);
      out.shake = 0.35 * (hit1 + hit2) + 0.2 * roar;
      break;
    }
    case 'astronaut': {
      // Zero-g: a push off the seat, a slow forward somersault high above the kart, and a soft landing.
      out.squash = -0.12 * bump(t, 0, 0.2) + 0.08 * bump(t, 0.12, 0.42) + 0.09 * thud(t, 1.32);
      out.lift = 0.98 * ramp(t, 0.1, 0.46) * (1 - ramp(t, 0.92, 1.34));
      out.pitch = fullTurn(t, 0.26, 1.08);
      out.armsUp = env(t, 0.12, 0.36, 1.12, 1.38);
      out.armDrop = 0.45 + 0.2 * Math.sin(t * 6);
      out.roll = 0.1 * Math.sin((t - 0.2) * 4.5) * env(t, 0.2, 0.4, 0.8, 1.1);
      break;
    }
    case 'cat': {
      // A long, slow stretch (tall, arms up, head back), a drop into a crouch, then a hop with a tail-flicking wiggle.
      const stretch = env(t, 0.06, 0.4, 0.6, 0.82);
      out.squash = -0.06 * bump(t, 0, 0.16) + 0.13 * stretch - 0.12 * bump(t, 0.72, 0.94) + 0.08 * thud(t, 1.24);
      out.torsoPitch = -0.04 * stretch;
      out.headPitch = -0.22 * stretch + 0.06 * bump(t, 0.7, 0.92);
      out.headRoll = 0.1 * bump(t, 0.2, 0.7) + 0.16 * env(t, 0.92, 1.04, 1.28, 1.46);
      out.armsUp = env(t, 0.06, 0.3, 0.6, 0.86);
      out.armDrop = 0.5 * (1 - ramp(t, 0.12, 0.42)) + 0.5 * ramp(t, 0.6, 0.8);
      const hop = jump(t, 0.88, 1.25);
      out.lift = 0.2 * hop + 0.03 * stretch;
      out.roll = 0.16 * Math.sin((t - 0.88) * 17) * hop;
      break;
    }
    case 'fox': {
      // A crouch, a leap with a full spin (arms whip out), a cool landing and a cocky wink.
      out.lift = 0.5 * ramp(t, 0.12, 0.34) * (1 - ramp(t, 0.8, 1.02));
      out.yaw = fullTurn(t, 0.25, 0.86);
      out.squash = -0.16 * bump(t, 0, 0.2) + 0.12 * bump(t, 0.12, 0.42) + 0.12 * thud(t, 1.0);
      out.armsUp = env(t, 0.12, 0.28, 0.88, 1.08);
      out.armDrop = 0.55 * (1 - ramp(t, 0.5, 0.78));
      out.blink = env(t, 1.06, 1.12, 1.32, 1.42);
      out.headRoll = 0.18 * env(t, 1.0, 1.14, 1.32, 1.47);
      out.headYaw = -0.18 * env(t, 1.0, 1.14, 1.32, 1.47);
      break;
    }
    case 'dino': {
      // Two heavy stomps (the stage shakes), then a leap with a tail whip: the body swings out and snaps back.
      const air = jump(t, 0.06, 0.3) + jump(t, 0.36, 0.6);
      const leap = ramp(t, 0.76, 0.94) * (1 - ramp(t, 1.18, 1.34));
      out.lift = 0.15 * air + 0.42 * leap;
      out.squash = 0.12 * thud(t, 0.29) * (1 - ramp(t, 0.36, 0.42)) + 0.12 * thud(t, 0.59) * (1 - ramp(t, 0.7, 0.8)) - 0.08 * bump(t, 0.66, 0.84) + 0.12 * thud(t, 1.31);
      out.shake = 0.8 * (bump(t, 0.29, 0.42) + bump(t, 0.59, 0.72)) + 0.5 * bump(t, 1.31, 1.44);
      out.flash = 0.35 * (bump(t, 0.29, 0.4) + bump(t, 0.59, 0.7));
      out.roll = 0.09 * (jump(t, 0.06, 0.3) - jump(t, 0.36, 0.6));
      const whip = t > 0.88 && t < 1.26 ? Math.sin((TAU * (t - 0.88)) / 0.38) * bump(t, 0.8, 1.34) : 0;
      out.yaw = 1.1 * whip;
      out.headYaw = -0.5 * whip; // eyes stay on the target
      out.headPitch = -0.1 * leap;
      out.armsUp = env(t, 0.76, 0.92, 1.2, 1.4);
      out.armDrop = 0.6;
      out.armFront = 0.3;
      break;
    }
    case 'penguin': {
      // Flippers out for a waddle (the body rocks side to side), a happy hop, and a little bow.
      const rock = wiggle(t, 2.9, 0.08, 0.22, 0.5, 0.68);
      out.roll = 0.09 * rock;
      out.torsoRoll = 0.08 * rock;
      out.headRoll = -0.13 * rock;
      out.lift = 0.05 * Math.abs(rock) + 0.36 * jump(t, 0.68, 1.1);
      out.squash = -0.14 * bump(t, 0.5, 0.74) + 0.12 * bump(t, 0.66, 0.92) + 0.12 * thud(t, 1.08);
      out.armsUp = env(t, 0.02, 0.18, 1.02, 1.22);
      out.armDrop = 1.0 - 0.95 * bump(t, 0.68, 1.06);
      out.armSwing = 0.35 * rock;
      out.torsoPitch = 0.1 * bump(t, 1.12, 1.48);
      out.headPitch = 0.08 * bump(t, 1.14, 1.5);
      break;
    }
    case 'owl': {
      // The head swivels far round to one side, then the other (the body leans along), a slow blink, then a wing flutter.
      const left = bump(t, 0.06, 0.56);
      const right = bump(t, 0.5, 1.0);
      out.headYaw = 2.3 * (left - right);
      out.headRoll = 0.1 * (left - right);
      out.torsoRoll = -0.05 * (left - right);
      out.blink = 0.95 * bump(t, 0.94, 1.16);
      const flap = env(t, 0.98, 1.08, 1.28, 1.42);
      out.armsUp = env(t, 0.94, 1.06, 1.3, 1.46);
      out.armDrop = 0.45 - 0.45 * Math.sin((t - 0.98) * 6 * TAU) * flap;
      out.squash = -0.1 * bump(t, 0.9, 1.08) + 0.08 * bump(t, 1.04, 1.24) + 0.08 * thud(t, 1.38);
      out.lift = 0.26 * jump(t, 1.02, 1.4);
      break;
    }
    case 'rhino': {
      // Paws the ground (two snorting head tosses), rears back, charges into something, and throws his arms up: got it!
      const toss1 = bump(t, 0.04, 0.24);
      const toss2 = bump(t, 0.26, 0.46);
      const rearBack = bump(t, 0.44, 0.68);
      const charge = ramp(t, 0.66, 0.8) * (1 - ramp(t, 0.83, 1.02));
      const win = env(t, 0.9, 1.06, 1.24, 1.44);
      out.headPitch = -0.2 * (toss1 + toss2) - 0.08 * rearBack - 0.04 * charge - 0.1 * win;
      out.squash = -0.09 * (toss1 + toss2) - 0.08 * rearBack + 0.1 * thud(t, 0.82) + 0.05 * win;
      out.torsoRoll = 0.05 * (toss1 - toss2);
      out.headRoll = wiggle(t, 4, 0.98, 1.08, 1.24, 1.42) * 0.07;
      out.torsoPitch = -0.04 * rearBack + 0.12 * charge;
      out.lift = 0.05 * jump(t, 0.66, 0.86) + 0.1 * jump(t, 0.98, 1.34);
      out.armsUp = win;
      out.armDrop = 0.5 * (1 - ramp(t, 0.96, 1.08));
      out.shake = 0.3 * (bump(t, 0.16, 0.26) + bump(t, 0.38, 0.48)) + 0.8 * bump(t, 0.81, 1.02);
      out.flash = 0.3 * bump(t, 0.81, 1.0);
      break;
    }
    case 'elephant': {
      // A deep breath in, rears up and trumpets (head and arms up, trembling), then a stage-shaking sit-down.
      const rear = env(t, 0.3, 0.52, 0.9, 1.1);
      out.headPitch = -0.28 * rear;
      out.squash = -0.09 * bump(t, 0.05, 0.36) + 0.07 * rear + 0.13 * thud(t, 1.1);
      out.armsUp = env(t, 0.22, 0.48, 0.96, 1.2);
      out.armDrop = 0.6 * (1 - ramp(t, 0.34, 0.54)) + 0.05 * Math.sin(t * 60) * rear;
      out.headRoll = wiggle(t, 9, 0.5, 0.6, 0.85, 1.0) * 0.05;
      out.lift = 0.12 * ramp(t, 0.3, 0.5) * (1 - ramp(t, 0.98, 1.12));
      out.shake = 0.8 * bump(t, 1.1, 1.26) + 0.15 * rear;
      out.flash = 0.25 * bump(t, 1.1, 1.26);
      break;
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Other small pure helpers of the selection stage
// ---------------------------------------------------------------------------

/**
 * Overshooting ease-out (0 -> 1, flies a bit past 1 and settles): the "pop in" of a model that was just swapped.
 * Returns 0 for u <= 0 and exactly 1 for u >= 1.
 */
export function popIn(u: number): number {
  if (u <= 0) return 0;
  if (u >= 1) return 1;
  const c1 = 1.9;
  const c3 = c1 + 1;
  const x = u - 1;
  return 1 + c3 * x * x * x + c1 * x * x;
}

/** Camera distance (m) at which a sphere of `radius` fits a view with the given vertical field of view and aspect. */
export function fitDistance(radius: number, fovDeg: number, aspect: number): number {
  const tanV = Math.tan((fovDeg * Math.PI) / 360);
  const tanH = tanV * Math.max(0.2, aspect);
  return radius / Math.min(tanV, tanH);
}
