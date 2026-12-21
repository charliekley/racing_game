/**
 * Thunderfoot Park: a jungle reserve where the exhibits got out. (Original course, about 1.56 km.)
 *
 *   1. PARK GATE     the start, then a sweep into the trees.
 *   2. THE MEADOW    a longneck stands over the road, stamping. The middle is safe; the boost pads are under its feet.
 *   3. THE CLIMB     two bends and a big hairpin up to the ridge (25 m).
 *   4. THE RAVINE    a kicker over a gorge with a waterfall in it.
 *   5. RUNNERS' DIP  down through the ferns, where a pack of little runners dashes across.
 *   6. THE FOSSIL    the road threads a colossal skeleton: in at the tail, out through the jaws.
 *   7. REX PADDOCK   a tyrannosaur leans over the broken fence and snaps at the inside line.
 *   8. THE CROSSING  a second longneck strolls across: go between its legs. Then a fast drop back to the gate.
 *
 * The route is written with the turtle (track/turtle.ts): straights and circle arcs whose numbers close the loop.
 */
import type { TrackDef } from '../types';
import { Turtle } from '../turtle';

const t = new Turtle(0, 0, 6, 90);
t.mark('start');
t.line(74.09).turn(50, 77.99).line(10.93);
t.turn(46, -124.83, 3).mark('meadow');
t.line(78.98).mark('climb');
t.turn(46, 127.75, 4).mark('climb2').turn(50, -54.29, 5).mark('hairpin').turn(44, 160.67, 7).mark('ridge');
t.line(93.26, -1).mark('ridgeEnd');
t.turn(48, -91.97, -5).line(13.17, -1).turn(46, 114.85, -4).mark('dip');
t.line(52.44, -1).mark('dipEnd');
t.turn(46, -100.4, 1).mark('fossil').turn(62, 97.88, -1).mark('jaws');
t.line(47.95).mark('paddockEnd');
t.turn(44, 124.55, 2).mark('crossing').line(20.91).mark('crossed');
t.turn(46, -115.39, -2).mark('drop').turn(46, 143.16, -7).mark('home');
t.line(67.31);

const route = t.route.slice(0, -1); // (the last point is the start again)

/** Control-point position of a named point, plus `m` metres along the road. */
function at(name: string, m = 0): number {
  let i = route.findIndex((p) => p.name === name);
  if (i < 0) throw new Error(`Thunderfoot Park: no point called ${name}`);
  const gap = (a: number) => {
    const p = route[a].p;
    const q = route[(a + 1) % route.length].p;
    return Math.hypot(q[0] - p[0], q[1] - p[1]);
  };
  while (m > gap(i)) { m -= gap(i); i = (i + 1) % route.length; }
  return i + m / gap(i);
}

export const thunderfootPark: TrackDef = {
  name: 'Thunderfoot Park',
  blurb: 'Drive under the longnecks, thread a fossil and keep clear of the rex.',
  points: route.map((r) => r.p),
  width: 17,
  offroadWidth: 5,
  bankPerCurvature: 4,
  maxBankDeg: 8,
  laps: 3,
  checkpoints: 14,
  itemRowSpacing: 300,
  walls: [
    { from: at('start', 95), to: at('start', 130), side: 'outer' },
    { from: at('meadow') - 3, to: at('meadow'), side: 'outer' },
    { from: at('climb', 15), to: at('climb2'), side: 'outer' },
    { from: at('hairpin', 10), to: at('ridge'), side: 'outer' },
    { from: at('ridgeEnd', 12), to: at('ridgeEnd', 75), side: 'outer' },
    { from: at('dip') - 3, to: at('dip'), side: 'outer' },
    { from: at('dipEnd', 12), to: at('fossil'), side: 'outer' },
    { from: at('jaws', 6), to: at('paddockEnd'), side: 'right' },
    { from: at('paddockEnd', 12), to: at('crossing'), side: 'outer' },
    { from: at('crossed', 12), to: at('drop'), side: 'outer' },
    { from: at('drop', 12), to: at('home'), side: 'outer' },
  ],
  ramps: [
    { at: at('ridge', 36), length: 12, height: 2.0, gap: 13, gapKind: 'void' },
    { at: at('dip', 4), length: 12, height: 0.9, shape: 'hump' },
    { at: at('drop', 78), length: 18, height: 1.1, shape: 'double' },
  ],
  boostPads: [
    { at: at('start', 40), offset: 0, length: 8, width: 5 },
    // Under the longneck's feet: worth a full boost, if you time it.
    { at: at('meadow', 30), offset: -0.6, length: 9, width: 4 },
    { at: at('meadow', 30), offset: 0.6, length: 9, width: 4 },
    { at: at('ridge', 12), offset: 0, length: 9, width: 6 },
    { at: at('ridgeEnd', 60), offset: 0.45, length: 8, width: 4.5 },
    { at: at('fossil', 40), offset: -0.42, length: 8, width: 4.5 },
    // Rex bait: the pad lies right in front of the spot where the jaws land.
    { at: at('jaws', 20), offset: 0.42, length: 8, width: 4.5 },
    { at: at('drop', 40), offset: 0.4, length: 8, width: 5 },
  ],
  hazards: [
    { kind: 'longneck', at: at('meadow', 42), mode: 'straddle', period: 8.4, phase: 0 },
    { kind: 'herd', at: at('dip', 32), period: 8.5, phase: 2, count: 6 },
    { kind: 'rex', at: at('jaws', 36), side: 1, period: 6.2, phase: 1.5 },
    { kind: 'longneck', at: at('crossing', 10), mode: 'cross', period: 36, phase: 4, span: 30, scale: 1.1 },
  ],
  terrain: { seed: 65, hills: { amplitude: 6, wavelength: 95 }, blend: 20 },
  scenery: {
    seed: 6500,
    trees: 90,
    buildings: 0,
    jungle: { giants: 46, fossil: { from: at('fossil', 8), to: at('jaws') }, gate: at('start', 66), falls: at('ridge', 55) },
  },
  theme: { grass: '#3f7a35', offroad: '#8a6a3f', sky: '#3f9fc4', horizon: '#cfe6c0', mood: 'jungle' },
};
