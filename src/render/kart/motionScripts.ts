/**
 * Every driver animation as a little script: "at time t, this is what the kart is doing". The clipping test
 * (motionCheck.ts) and the contact-sheet tool both play them, so what is measured is what is looked at.
 * The scripts feed the rig the same inputs KartView does in a race, including how long things last.
 */
import { MAX_LEAN } from './bodyMotion';
import type { DriverInput } from './driverRig';

export interface MotionScript {
  name: string;
  /** Seconds. */
  duration: number;
  /** Both hands must hold the steering wheel all the time. */
  handsOn?: boolean;
  /** Plays the pick animation from t = 0 (the selection stage and the podium), seen from this turntable angle. */
  pick?: { lookOffset: number };
  /** Call `rig.throwItem()` at these times (s). */
  throwAt?: number[];
  /** Set the inputs for time `t`. `inp` was reset to idle just before. */
  play(t: number, inp: DriverInput): void;
}

/** Eased 0..1..0 head turn like HeadLook's: starts at `a`, is held until `b`. */
const lookAt = (t: number, a: number, b: number) => {
  const up = Math.min(1, Math.max(0, (t - a) / 0.35));
  const down = Math.min(1, Math.max(0, (t - b) / 0.5));
  const u = up * (1 - down);
  return u * u * (3 - 2 * u);
};
/** Steering and the body lean that follows it (KartView leans it toward the outside). */
const turn = (inp: DriverInput, steer: number, roll = steer) => {
  inp.steer = steer;
  inp.bodyRoll = roll * MAX_LEAN;
  inp.speed01 = 0.8;
};

const trick = (name: string, airtime: number): MotionScript => ({
  name,
  duration: Math.max(1.5, airtime + 0.6),
  play(t, inp) {
    inp.airborne = t > 0.1 && t < 0.1 + airtime;
    inp.trick = t > 0.2 && inp.airborne ? Math.min(1, (t - 0.2) / 0.7) : -1;
    inp.look = lookAt(t, 0.5, 1.4); // the face system asks for a look at the camera right after a trick
    inp.lookSide = 1;
  },
});

export const MOTION_SCRIPTS: MotionScript[] = [
  // Lock to lock, once smoothly and once by yanking the wheel; the body rolls either way (banked roads).
  { name: 'steer', duration: 3.2, handsOn: true, play: (t, inp) => (t < 1.6 ? turn(inp, Math.sin((t * Math.PI) / 0.8)) : turn(inp, t < 2.4 ? 1 : -1, t < 2 || t > 2.8 ? 1 : -1)) },
  {
    name: 'drift',
    duration: 3,
    handsOn: true,
    play(t, inp) {
      const d = t < 1.5 ? 1 : -1;
      const u = t % 1.5;
      inp.airborne = u < 0.25; // the hop that starts a drift
      turn(inp, u < 0.8 ? d : -d * 0.4, d);
      inp.drift = u > 0.25 && u < 1.3 ? d : 0;
      inp.boosting = u > 1.3;
    },
  },
  { name: 'boost, brake', duration: 1.8, handsOn: true, play: (t, inp) => { inp.boosting = t < 0.9; inp.accel = t < 0.9 ? 1 : -1; } },
  { name: 'look back left', duration: 1.8, handsOn: true, play: (t, inp) => { turn(inp, Math.sin(t * 5)); inp.look = lookAt(t, 0, 1.2); inp.lookSide = 1; } },
  { name: 'look back right', duration: 1.8, handsOn: true, play: (t, inp) => { turn(inp, -Math.sin(t * 5)); inp.look = lookAt(t, 0, 1.2); inp.lookSide = -1; } },
  trick('trick', 1.0),
  trick('trick, short hop', 0.45), // lands before the flourish is over
  { name: 'big landing', duration: 1.4, handsOn: true, play: (t, inp) => { inp.airborne = t < 0.7; } },
  {
    name: 'spun out',
    duration: 2.4,
    play(t, inp) {
      inp.spun = t < 1.3;
      inp.look = lookAt(t, 1.04, 1.9);
      inp.lookSide = -1;
    },
  },
  { name: 'celebrate', duration: 2.6, play: (t, inp) => { turn(inp, Math.sin(t * 3) * 0.6); inp.celebrate = t < 2; } },
  { name: 'sulk', duration: 3, play: (t, inp) => { inp.sulk = t < 2; inp.celebrate = t < 2; } },
  { name: 'throw', duration: 1.6, throwAt: [0.1, 0.9], play: (t, inp) => turn(inp, t < 0.8 ? 0 : 1) },
  // The pick move, watched from straight ahead and from both ends of the turntable's swing; the winner on the
  // podium goes straight on into the celebration.
  { name: 'pick', duration: 1.7, pick: { lookOffset: 0 }, play: () => {} },
  { name: 'pick, seen from left', duration: 1.7, pick: { lookOffset: 0.8 }, play: () => {} },
  { name: 'pick, seen from right', duration: 1.7, pick: { lookOffset: -0.8 }, play: () => {} },
  { name: 'podium winner', duration: 2.8, pick: { lookOffset: 0 }, play: (t, inp) => { inp.celebrate = t > 1.5; } },
];
