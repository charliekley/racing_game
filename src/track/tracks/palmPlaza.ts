/** Palm Plaza. Two levels meet on a straight runway before the fountain.
 * The return climbs around the atrium, reverses onto the parking roof and
 * sweeps downhill through the palm promenade. Coordinates are in metres.
 */
import type { TrackDef } from '../types';
import { Turtle, type RoutePoint } from '../turtle';
import { ESCALATOR_SCHEDULE } from '../../sim/hazards/escalator';

const rad = (deg: number): number => (deg * Math.PI) / 180;


/** Height of the upper floor (m); the ground floor and the plaza are at 0. */
export const UPPER = 13;
/** Road width (m) everywhere on the main road, both escalator lanes included. */
export const MALL_WIDTH = 16;
/** Width of the lower (ground-floor) route of the atrium split (m): wider than the gallery. */
export const LOW_WIDTH = 18;
/** Length (m) of the moving part of each escalator. */
export const ESC_LEN = 78;
const ESC_R = 40;
const ESC_DEG = 25;
const ESC_LINE = 14;
/** The climbing turn: radius (m) and how far round it goes (degrees). */
export const SPIRAL_R = 43;
export const SPIRAL_DEG = 128;
/** Height of the kicker at the gallery's edge (m above the upper floor) and its length (m). */
export const LEDGE_KICK = 1.7;
const LEDGE_KICK_LEN = 11;

const t = new Turtle(0, 0, 0, 90).mark('start');

/**
 * A pair of escalators: the main lane swings `swing` (+1 = a turtle right turn) away from the fork's axis, runs ESC_LEN m
 * straight while the height changes by `dy`, and swings back. Named points: `${name}A` (fork), `${name}On` / `${name}Off`
 * (the moving part), `${name}B` (merge). The other lane is the main lane mirrored across the axis (see `escalatorLane`).
 */
function escalators(name: string, dy: number, swing: 1 | -1): void {
  t.mark(`${name}A`);
  t.turn(ESC_R, swing * ESC_DEG).line(ESC_LINE).turn(ESC_R, -swing * ESC_DEG).mark(`${name}On`);
  t.line(ESC_LEN, dy).mark(`${name}Off`);
  t.turn(ESC_R, -swing * ESC_DEG).line(ESC_LINE).turn(ESC_R, swing * ESC_DEG).mark(`${name}B`);
}

// ---- 1. The plaza and the entrance escalators: up into the mall (the main lane swings north, the other south) ----
t.line(40);
escalators('e1', UPPER, -1);

// ---- 2. Sky Gallery (upper floor): an S along the gallery, then the split ----
t.line(12).mark('gallery').turn(46, 32).mark('gal1').turn(46, -32).line(12).mark('split');

// The upper level bends around the east end and sweeps into the straight merge.
// Both levels have at least 25 m to settle before the fountain kicker.
t.line(8).turn(63, -24).turn(63, 24).line(6).mark('galPad').turn(49, 90).mark('galTurn').line(12);
escalators('e2', -UPPER, 1);
t.line(12).turn(46, 90).mark('gardenIn').turn(63, -24).turn(63, 24).line(24).mark('rejoin');
t.line(28).mark('fountain').line(25).mark('fountainOut').line(14);

// The garden rises into two opposing hairpins. The second opens onto the
// car deck, with no road crossing below the exit or gate pillars.
t.mark('g1').turn(49, 32).mark('g2').turn(49, -32).mark('gardenOut');
t.line(5).mark('spiralIn').turn(SPIRAL_R, SPIRAL_DEG, UPPER).mark('spiralOut');
t.turn(SPIRAL_R, -SPIRAL_DEG).line(16).mark('mallExit');
t.line(20).mark('deckIn').turn(66, 37).turn(66, -37).turn(66, -37).turn(66, 37).mark('deckEnd');

// A descending double apex with a straight between turns. Solve the
// straight from the remaining Z displacement so the grid stays level.
const hairpin = 40;
const dropRun = -t.z - 2 * hairpin;
t.line(8).mark('ramp1').turn(hairpin, 90, -5).mark('ramp2');
t.line(dropRun, -3).mark('ramp3').turn(hairpin, 90, -5).mark('rampEnd');
const wave = 31;
const radius = 47;
t.line(6).mark('home1').turn(radius, -wave).turn(radius, wave * 2).mark('home2').turn(radius, -wave);
t.line(-t.x);

const route: RoutePoint[] = t.route;
if (Math.hypot(route[route.length - 1].p[0] - route[0].p[0], route[route.length - 1].p[1] - route[0].p[1]) < 1.5) route.pop();
else throw new Error(`palmPlaza: the lap does not close (${route[route.length - 1].p[0].toFixed(1)}, ${route[route.length - 1].p[1].toFixed(1)})`);

/**
 * Smooth the heights (a triangular average over +-SMOOTH_M metres of road): the turtle steps the grade arc by arc, and a
 * sudden grade change at speed is a ramp (the crest-launch rule). The flat floors stay flat, the escalators, the spiral
 * and the ramp get eased ends.
 */
const SMOOTH_M = 24;
{
  const n = route.length;
  const d: number[] = [0];
  for (let k = 1; k <= n; k++) {
    const a = route[k - 1].p;
    const b = route[k % n].p;
    d.push(d[k - 1] + Math.hypot(b[0] - a[0], b[1] - a[1]));
  }
  const L = d[n];
  for (let pass = 0; pass < 2; pass++) {
    const y = route.map((r) => r.p[2]);
    route.forEach((r, i) => {
      let sum = 0;
      let wsum = 0;
      for (let j = 0; j < n; j++) {
        let dd = Math.abs(d[j] - d[i]);
        dd = Math.min(dd, L - dd);
        const w = 1 - dd / SMOOTH_M;
        if (w <= 0) continue;
        sum += w * y[j];
        wsum += w;
      }
      r.p[2] = sum / wsum;
    });
  }
}
const points = route.map((r) => r.p);

/** Position of a named point, in control-point units. */
export function at(name: string): number {
  const i = route.findIndex((r) => r.name === name);
  if (i < 0) throw new Error(`palmPlaza: no point named "${name}"`);
  return i;
}

/** Control-point units `ds` metres further along the road from a named point (negative = back). */
export function along(name: string, ds: number): number {
  let i = at(name);
  let remaining = ds;
  const n = route.length;
  const segLen = (k: number) => {
    const a = route[((k % n) + n) % n].p;
    const b = route[(((k + 1) % n) + n) % n].p;
    return Math.hypot(b[0] - a[0], b[1] - a[1]);
  };
  if (remaining < 0) {
    while (remaining < 0) {
      i--;
      remaining += segLen(i);
    }
    return i + remaining / segLen(i);
  }
  for (;;) {
    const len = segLen(i);
    if (remaining <= len) return i + remaining / len;
    remaining -= len;
    i++;
  }
}

type P3 = [number, number, number];

/** A point mirrored across the axis of the fork at `${name}A` (the line through it along the road's heading there). */
function mirrorAcross(name: string): (p: P3) => P3 {
  const a = route[at(`${name}A`)];
  const ux = Math.sin(rad(a.heading));
  const uz = Math.cos(rad(a.heading));
  return (p) => {
    const vx = p[0] - a.p[0];
    const vz = p[1] - a.p[1];
    const along = vx * ux + vz * uz;
    return [a.p[0] + 2 * along * ux - vx, a.p[1] + 2 * along * uz - vz, p[2]];
  };
}

/**
 * The second lane of an escalator pair (a deck branch): the main lane's moving part mirrored across the fork's axis, same
 * heights. The split arcs are left out: the branch builder adds its own straight 16 m lead at each junction (a deck
 * leaves the main centre line at 9 degrees) and a smooth curve to the first point.
 */
function escalatorLane(name: string): P3[] {
  const m = mirrorAcross(name);
  return route.slice(at(`${name}On`), at(`${name}Off`) + 1).map((r) => m(r.p));
}
const E1_POINTS = escalatorLane('e1');
const E2_POINTS = escalatorLane('e2');

// Both ends are exact mirrors of the 9 degree lead the deck builder adds.
// Work backwards from the merge for the second bend. The two arcs end
// facing south, joined by an eased slalom on the atrium floor.
const LOW_POINTS: P3[] = (() => {
  const [ax, az] = route[at('split')].p;
  const [bx, bz] = route[at('rejoin')].p;
  const bend = (x: number, z: number, sign: number): P3[] => {
    const path = new Turtle(x, z, 0, 90 + sign * 9);
    path.line(22);
    for (let i = 0; i < 15; i++) path.turn(43, sign * 81 / 15);
    return path.route.slice(-16).map(({ p }) => p);
  };
  const entry = bend(ax, az, 1);
  const exit = bend(bx, bz, -1).reverse();
  const [x, z] = entry[entry.length - 1];
  const [endX, endZ] = exit[0];
  const landing = z - 63;
  const floor: P3[] = [];
  for (let j = 0; j <= 24; j++) {
    const u = j / 24;
    const ease = u * u * (3 - 2 * u);
    floor.push([x + (endX - x) * ease - 24 * Math.sin(Math.PI * u) ** 2, landing + (endZ - landing) * u, 0]);
  }
  for (const p of entry) p[2] = UPPER;
  return [...entry, [x, z - 5, UPPER], [x, z - 5 - LEDGE_KICK_LEN, UPPER + LEDGE_KICK],
    [x, z - 7 - LEDGE_KICK_LEN, 0], [x, z - 35, 0], ...floor.slice(0, -1), ...exit];
})();

/** Main-road stretches (control-point units) with walls. */
type Wall = TrackDef['walls'][number];
const wall = (from: number, to: number, side: Wall['side'] = 'both'): Wall => ({ from, to, side });

/** Boost pad `ds` metres past a named point. */
const pad = (name: string, ds: number, offset = 0, length = 8, width = 6) => ({ at: along(name, ds), offset, length, width });

/**
 * Walls round a deck fork: both sides, except the side where the deck leaves / rejoins, which stays OPEN for `open` metres
 * after the split and before the merge (a kart steps from the main road onto a deck only once it is off the main road's
 * kerb, so the opening must outlast the point where the two roads have pulled apart).
 */
function forkWalls(a: string, b: string, side: 'left' | 'right', open = 52): Wall[] {
  const keep = side === 'left' ? 'right' : 'left';
  return [wall(along(a, -6), along(a, open), keep), wall(along(a, open), along(b, -open)), wall(along(b, -open), along(b, 6), keep)];
}

// Stagger the clock by the travel time between bays at racing speed.
// A quick driver meets an alternating slalom whichever half-cycle they enter.
const bays = [26, 66, 106, 146].map((distance, i) => ({
  kind: 'car' as const, from: along('deckIn', distance - 2), to: along('deckIn', distance + 2),
  dir: (i % 2 ? -1 : 1) as 1 | -1, sides: [1, -1] as (1 | -1)[],
  period: 11, phase: (40 / 28) * i, lane: 3.7,
}));

export const palmPlaza: TrackDef = {
  name: 'Palm Plaza',
  blurb: 'A bright two-storey shopping mall: switching escalators, a split between the gallery and the atrium floor with a leap off the ledge, a garden fountain jump, a rooftop switchback and four cars shuttling across the parking deck.',
  points,
  width: MALL_WIDTH,
  // No grass verge indoors: the glass railings stand right at the kerb (and a deck lane's floor ends there too).
  offroadWidth: 2,
  // Flat floors (no banking): the deck lanes beside the main road are flat too, so stepping from one onto the other is seamless.
  bankPerCurvature: 0,
  maxBankDeg: 0,
  walls: [
    // The plaza is open; railings from the entrance fork on.
    ...forkWalls('e1A', 'e1B', 'left'),
    wall(along('e1B', 6), along('split', -6)),
    // The atrium split: the lower route leaves on the driver's left; the gallery's left side stays open for it.
    wall(along('split', -6), along('split', 60), 'right'),
    wall(along('split', 60), along('e2A', -6)),
    ...forkWalls('e2A', 'e2B', 'right'),
    wall(along('e2B', 6), along('rejoin', -68)),
    wall(along('rejoin', -68), along('rejoin', 6), 'right'),
    // Garden: low planter walls, open round the fountain pool (the pool rim is part of the road).
    wall(along('rejoin', 6), along('fountain', -6)),
    wall(at('fountainOut'), at('mallExit')),
    wall(at('mallExit'), along('start', -28)),
  ],
  ramps: [
    // The fountain's rim: a low kicker over the pool (a trick off it pays a boost; the floating boxes are over the pool).
    { at: at('fountain'), length: 10, height: 1.4, shape: 'kicker' },
    { at: along('ramp2', 25), length: 9, height: 1.15, shape: 'kicker' },
  ],
  boostPads: [
    pad('start', 14),
    pad('e1B', 2, 0.3),
    pad('gal1', 0, -0.35),
    pad('galPad', -7, 0.16, 10, 10),
    pad('galPad', 22, -0.18, 9, 9),
    pad('galTurn', 4, 0.35),
    pad('e2B', 0, 0, 9, 10),
    pad('gardenIn', 0, 0, 10, 11),
    pad('rejoin', 2, 0, 8, 7), //  the run-up to the fountain
    pad('spiralIn', 3, -0.15, 9, 10),
    pad('spiralIn', 50, -0.35),
    pad('spiralOut', 37, 0.34),
    pad('deckEnd', 3, -0.25),
    pad('ramp2', 14, 0, 10, 7),
    pad('rampEnd', 10, 0.28), pad('home2', 2, -0.31),
  ],
  grassPatches: [
    { at: along('g1', 4), offset: 0.5, length: 16, width: 7 },
    { at: along('g1', 30), offset: -0.5, length: 14, width: 7 },
  ],
  floatingItemRows: [{ at: along('fountain', 19), lift: 2.2 }],
  laps: 3,
  checkpoints: 10,
  itemRowSpacing: 260, // about six rows a lap (half the old density), like the other tracks
  scenery: {
    seed: 88,
    trees: 0,
    buildings: 0,
    mall: {
      seed: 5,
      upper: UPPER,
      upperFloor: [{ from: at('e1Off'), to: at('e2On') }],
      garden: { from: at('rejoin'), to: at('gardenOut') },
      fountain: { at: at('fountain'), length: 24 },
      spiral: { from: at('spiralIn'), to: at('spiralOut') },
      deck: { from: at('mallExit'), to: at('ramp1') },
      low: 2,
      // The building: round everything from the top of the entrance escalators to the top of the spiral.
      building: [
        [150, 48], [452, 48], [452, -350], [78, -350],
        [78, -80], [150, -80],
      ],
    },
  },
  theme: { grass: '#7fbf5a', offroad: '#d9d2c4', sky: '#8fcfff', horizon: '#ead8bd', mood: 'mall' },
  // (The terrain is only the floor the scenery stands on: level with the road for 12 m either side, then a wide blend.
  // The renderer draws its own floors instead of the terrain.)
  terrain: { blend: 30 },
  shortcuts: [
    // The entrance escalators' second lane (on the driver's left of the main lane).
    { from: at('e1A'), to: at('e1B'), points: E1_POINTS, width: MALL_WIDTH, deck: true, hold: true, surface: 'road', walls: [{ from: 0.9, to: E1_POINTS.length + 0.1, side: 'both' }] },
    // The down escalators' second lane (on the driver's right).
    { from: at('e2A'), to: at('e2B'), points: E2_POINTS, width: MALL_WIDTH, deck: true, hold: true, surface: 'road', walls: [{ from: 0.9, to: E2_POINTS.length + 0.1, side: 'both' }] },
    // The lower route of the atrium split: over the ledge and down the atrium floor (a sharp height line: deckSmooth 1).
    { from: at('split'), to: at('rejoin'), points: LOW_POINTS, width: LOW_WIDTH, deck: true, hold: true, surface: 'road', deckSmooth: 1, alternate: true, walls: [
      { from: 0.2, to: LOW_POINTS.length + 0.8, side: 'left' },
      { from: 11, to: LOW_POINTS.length - 10, side: 'right' },
    ] },
  ],
  hazards: [
    {
      kind: 'escalator',
      period: ESCALATOR_SCHEDULE.reduce((a, s) => a + s[2], 0),
      phase: 12,
      from: at('e1On'),
      to: at('e1Off'),
      branch: 0,
      branchFrom: E1_POINTS[0].slice(0, 2) as [number, number],
      branchTo: E1_POINTS[E1_POINTS.length - 1].slice(0, 2) as [number, number],
      mascot: false,
    },
    {
      kind: 'escalator',
      period: ESCALATOR_SCHEDULE.reduce((a, s) => a + s[2], 0),
      from: at('e2On'),
      to: at('e2Off'),
      branch: 1,
      branchFrom: E2_POINTS[0].slice(0, 2) as [number, number],
      branchTo: E2_POINTS[E2_POINTS.length - 1].slice(0, 2) as [number, number],
    },
    ...bays,
  ],
};
