/**
 * Plays every animation (motionScripts.ts) on a real kart model and measures, frame by frame, how deep each
 * driver part is inside anything it should not touch: the kart, the steering wheel, and the driver's OWN other
 * parts (raised arms used to go straight through the big heads). Used by motion.test.ts; see solid.ts for how a
 * depth is measured.
 *
 * Contacts that are fine and therefore not counted:
 *  - the neck and shoulder joints, where the parts are meant to overlap (a small ball around each joint);
 *  - hands on the steering wheel and its column;
 *  - whatever is already inside the hull or seat when the driver sits still (the hips, the feet in the footwell: nobody
 *    can see them move in there). Everything else has to stay outside.
 */
import * as THREE from 'three';
import { CHARACTERS, paletteFor } from '../../shared/characters';
import { buildKartModel, type KartModel } from '../kartModel';
import { STYLE_BUILDERS, buildSteeringWheelGeometry } from './bodies';
import { DriverRig, IDLE_INPUT, type DriverInput } from './driverRig';
import { ARM_LEN } from './drivers';
import { PartBuilder, withDetail } from './geo';
import { MOTION_SCRIPTS, type MotionScript } from './motionScripts';
import { PICK_DURATION, pickPose } from './pickAnim';
import { Solid, surfacePoints, type TriMesh } from './solid';

export interface Clip {
  script: string;
  /** What is inside what, e.g. "arm in head". */
  pair: string;
  /** Deepest overlap (m) and when it happened (s). */
  depth: number;
  t: number;
  /** Seconds spent deeper than 2 cm. */
  secs: number;
  /** Where, in the space of the second part. */
  at: [number, number, number];
}

interface Part {
  points: Float32Array;
  solid: Solid;
}
interface Placed extends Part {
  world: THREE.Matrix4;
}

const make = (meshes: TriMesh[], h = 0.02): Part => ({ points: surfacePoints(meshes), solid: new Solid(meshes, h) });
const geoMesh = (g: THREE.BufferGeometry): TriMesh => ({ pos: g.getAttribute('position').array as Float32Array, index: g.index!.array });
const EMPTY: Part = { points: new Float32Array(0), solid: new Solid([]) };

// --- the kart: solid groups by tag, in body space ------------------------------------------------

type Tag = 'hull' | 'seat' | 'column' | 'frame';
const kartCache = new Map<number, Record<Tag, Part>>();

function kartParts(style: number): Record<Tag, Part> {
  let k = kartCache.get(style);
  if (k) return k;
  const tags: Record<string, TriMesh[]> = {};
  PartBuilder.tap = (tag, pos, index) => void (tags[tag] ??= []).push({ pos: Float32Array.from(pos), index: Uint32Array.from(index) });
  try {
    withDetail(0.4, () => STYLE_BUILDERS[style](new PartBuilder(), false));
  } finally {
    PartBuilder.tap = null;
  }
  k = { hull: EMPTY, seat: EMPTY, column: EMPTY, frame: EMPTY };
  for (const t of Object.keys(k) as Tag[]) {
    if (!tags[t]) continue;
    const p = make(tags[t]);
    // Only what a driver can reach.
    const near: number[] = [];
    for (let i = 0; i < p.points.length; i += 3) {
      if (Math.abs(p.points[i]) < 1.1 && p.points[i + 1] > 0.25 && Math.abs(p.points[i + 2] + 0.3) < 1.3) near.push(p.points[i], p.points[i + 1], p.points[i + 2]);
    }
    k[t] = { solid: p.solid, points: new Float32Array(near) };
  }
  kartCache.set(style, k);
  return k;
}

// --- the driver: one part per rigid piece, in its own space ----------------------------------------

const driverCache = new Map<number, { head: Part; torso: Part; tail: Part; arm: Part; wheel: Part }>();

function driverParts(character: number, model: KartModel) {
  let d = driverCache.get(character);
  if (d) return d;
  const geo = (o: THREE.Object3D) => (o.children[0] as THREE.Mesh).geometry;
  const headGeo = geo(model.head);
  const base = geoMesh(headGeo);
  const head = make([base]);
  // Faces move: add the points of every expression that stick out of the neutral head (open beaks and mouths).
  const extra: number[] = [];
  for (const m of headGeo.morphAttributes.position ?? []) {
    const pos = new Float32Array(base.pos.length);
    for (let i = 0; i < pos.length; i++) pos[i] = base.pos[i] + (m.array as Float32Array)[i];
    for (let v = 0; v < pos.length; v += 3) {
      const moved = Math.hypot(m.array[v], m.array[v + 1], m.array[v + 2]) > 0.004;
      if (moved && head.solid.depthAt(pos[v], pos[v + 1], pos[v + 2]) === 0) extra.push(pos[v], pos[v + 1], pos[v + 2]);
    }
  }
  head.points = new Float32Array([...head.points, ...extra]);
  const torso = make([geoMesh(geo(model.torso))]);
  // Everything behind the back: triangles whose three corners are further back than the body itself.
  const body = geoMesh(geo(model.torso));
  const behind: number[] = [];
  for (let i = 0; i + 2 < body.index.length; i += 3) {
    const t = [body.index[i], body.index[i + 1], body.index[i + 2]];
    if (t.every((v) => body.pos[v * 3 + 2] < -0.25)) behind.push(...t);
  }
  const tailMesh: TriMesh = { pos: body.pos, index: behind };
  const tail: Part = behind.length ? { points: surfacePoints([tailMesh]), solid: new Solid([]) } : EMPTY;
  d = { head, torso, tail, arm: make([geoMesh(geo(model.arms[1]))], 0.012), wheel: make([geoMesh(buildSteeringWheelGeometry())], 0.012) };
  driverCache.set(character, d);
  return d;
}

// --- measuring -----------------------------------------------------------------------------------

const _inv = new THREE.Matrix4();
const _m = new THREE.Matrix4();
const _s = new THREE.Vector3();
/** Result of the last `deepest` call. */
const hit = { depth: 0, x: 0, y: 0, z: 0 };

/**
 * Deepest point of `a` inside `b`. `skip` ignores a ball in a's own space (a joint). `rest` holds each point's depth when the
 * driver sits still: points that are inside then do not count.
 */
function deepest(a: Placed, b: Placed, skip?: { c: readonly number[]; r: number }, rest?: Float32Array, record?: Float32Array): number {
  _inv.copy(b.world).invert();
  const e = _m.multiplyMatrices(_inv, a.world).elements;
  const k = _s.setFromMatrixScale(b.world).x; // metres per unit of b's space
  const p = a.points;
  const { min, max } = b.solid;
  hit.depth = 0;
  for (let i = 0; i < p.length; i += 3) {
    const px = p[i];
    const py = p[i + 1];
    const pz = p[i + 2];
    const x = e[0] * px + e[4] * py + e[8] * pz + e[12];
    if (x < min.x || x > max.x) continue;
    const y = e[1] * px + e[5] * py + e[9] * pz + e[13];
    if (y < min.y || y > max.y) continue;
    const z = e[2] * px + e[6] * py + e[10] * pz + e[14];
    if (z < min.z || z > max.z) continue;
    if (skip && (px - skip.c[0]) ** 2 + (py - skip.c[1]) ** 2 + (pz - skip.c[2]) ** 2 < skip.r * skip.r) continue;
    let depth = b.solid.depthAt(x, y, z) * Math.abs(k);
    if (record) record[i / 3] = depth;
    if (rest && rest[i / 3] > 0.008) continue;
    if (depth > hit.depth) {
      hit.depth = depth;
      hit.x = x;
      hit.y = y;
      hit.z = z;
    }
  }
  return hit.depth;
}

const ZERO = [0, 0, 0] as const;
/** Joints, in the space of the part whose points are tested (radii in that part's units). */
const NECK_ON_TORSO = { c: [0, 0.44, 0], r: 0.17 };
const NECK_ON_HEAD = { c: ZERO, r: 0.2 };
const SHOULDER_ON_ARM = { c: ZERO, r: 0.15 };
const SHOULDER_ON_TORSO = [{ c: [-0.17, 0.4, 0.03], r: 0.15 }, { c: [0.17, 0.4, 0.03], r: 0.15 }];

export interface MotionOptions {
  scripts?: readonly MotionScript[];
  /** Frames per second to look at (the rig itself always runs at 60). */
  fps?: number;
}

/** Play the scripts on one combo. Returns, per script and pair, the deepest overlap over time (deepest first). */
export function checkMotion(style: number, character: number, opts: MotionOptions = {}): Clip[] {
  const model = buildKartModel('#888888', style, character, 'mid', paletteFor(character));
  const parts = driverParts(character, model);
  const kart = kartParts(style);
  const species = CHARACTERS[character].look.species;
  const inp: DriverInput = { ...IDLE_INPUT };
  const place = (p: Part, o: THREE.Object3D): Placed => ({ ...p, world: o.matrixWorld });
  const head = place(parts.head, model.head);
  const torso = place(parts.torso, model.torso);
  // Tails and the backpack are part of the torso piece, but they have no business inside the seat or the bodywork, ever.
  const tail = place(parts.tail, model.torso);
  const arms = model.arms.map((a) => place(parts.arm, a));
  const wheel = place(parts.wheel, model.steeringWheel);
  const hull = place(kart.hull, model.body);
  const seat = place(kart.seat, model.body);
  const frame = place(kart.frame, model.body);

  const clips = new Map<string, Clip & { lastT: number }>();
  const step = Math.max(1, Math.round(60 / (opts.fps ?? 20)));
  let script = '';
  let t = 0;
  const note = (pair: string) => {
    if (hit.depth <= 0) return;
    const key = `${script}|${pair}`;
    let c = clips.get(key);
    if (!c) clips.set(key, (c = { script, pair, depth: 0, t: 0, secs: 0, at: [0, 0, 0], lastT: -1 }));
    if (hit.depth > 0.02 && c.lastT !== t) {
      c.secs += step / 60;
      c.lastT = t;
    }
    if (hit.depth > c.depth) {
      c.depth = hit.depth;
      c.t = t;
      c.at = [hit.x, hit.y, hit.z];
    }
  };
  const both = (name: string, a: Placed, b: Placed) => {
    deepest(a, b);
    note(name);
    deepest(b, a);
    note(name);
  };

  // How deep everything sits when the driver just sits there.
  const rest = { hull: new Float32Array(torso.points.length / 3), seat: new Float32Array(torso.points.length / 3), armHull: arms.map((a) => new Float32Array(a.points.length / 3)) };
  {
    const rig = new DriverRig(model);
    for (let f = 0; f < 30; f++) rig.update(1 / 60, inp);
    model.root.updateMatrixWorld(true);
    deepest(torso, hull, undefined, undefined, rest.hull);
    deepest(torso, seat, undefined, undefined, rest.seat);
    arms.forEach((a, i) => deepest(a, hull, undefined, undefined, rest.armHull[i]));
  }

  for (const s of opts.scripts ?? MOTION_SCRIPTS) {
    script = s.name;
    const rig = new DriverRig(model);
    Object.assign(inp, IDLE_INPUT);
    for (let f = 0; f < 20; f++) rig.update(1 / 60, inp);
    const frames = Math.round(s.duration * 60);
    for (let f = 0; f <= frames; f++) {
      t = f / 60;
      Object.assign(inp, IDLE_INPUT);
      s.play(t, inp);
      if (s.throwAt?.some((at) => Math.round(at * 60) === f)) rig.throwItem();
      const pose = s.pick ? pickPose(species, t < PICK_DURATION ? t : 0) : null;
      model.body.rotation.z = 0;
      rig.update(1 / 60, inp);
      if (pose) rig.applyPick(pose, Math.sin(t * 2.1) * 0.012, Math.sin(t * 1.3) * 0.025, s.pick!.lookOffset);
      if (f % step) continue;
      model.root.updateMatrixWorld(true);
      if (s.handsOn) {
        // Distance from the middle of each hand to the rim (a circle in the steering wheel's own space).
        for (const arm of model.arms) {
          const h = model.steeringWheel.worldToLocal(arm.localToWorld(new THREE.Vector3(0, 0, ARM_LEN)));
          hit.depth = Math.hypot(Math.hypot(h.x, h.y) - model.wheelSpec.handRadius, h.z);
          hit.x = h.x;
          hit.y = h.y;
          hit.z = h.z;
          note('hand off the wheel');
        }
      }
      both('head / kart frame', head, frame);
      both('head / seat', head, seat);
      both('head / hull', head, hull);
      both('head / steering wheel', head, wheel);
      deepest(head, torso, NECK_ON_HEAD);
      note('head / torso');
      deepest(torso, head, NECK_ON_TORSO);
      note('head / torso');
      both('torso / kart frame', torso, frame);
      both('torso / steering wheel', torso, wheel);
      deepest(torso, hull, undefined, rest.hull);
      note('torso / hull');
      deepest(torso, seat, undefined, rest.seat);
      note('torso / seat');
      deepest(tail, hull);
      note('tail / hull');
      deepest(tail, seat);
      note('tail / seat');
      for (let i = 0; i < 2; i++) {
        deepest(arms[i], head, SHOULDER_ON_ARM);
        note('arm / head');
        both('arm / kart frame', arms[i], frame);
        both('arm / seat', arms[i], seat);
        deepest(arms[i], hull, undefined, rest.armHull[i]);
        note('arm / hull');
        deepest(arms[i], torso, SHOULDER_ON_ARM);
        note('arm / torso');
        deepest(torso, arms[i], SHOULDER_ON_TORSO[i]);
        note('arm / torso');
      }
      both('arm / arm', arms[0], arms[1]);
    }
  }
  return [...clips.values()].sort((a, b) => b.depth - a.depth);
}

// --- the four wheels ----------------------------------------------------------------------------------

/**
 * The wheels stay on the road while the bodywork leans, pitches and bobs above them (KartView), and the front ones steer:
 * how deep do mudguards and side pods cut into the tyres? `pose` puts the body and wheels in one extreme pose.
 * Suspension parts that reach into the wheel at rest do not count.
 */
export function checkWheels(style: number, pose: (model: KartModel) => void): { depth: number; wheel: number; at: [number, number, number] } {
  const model = buildKartModel('#888888', style, 0, 'mid');
  const kart = kartParts(style);
  const worst = { depth: 0, wheel: -1, at: [0, 0, 0] as [number, number, number] };
  const wheels = model.wheels.map((w) => ({ ...make([geoMesh(w.geometry)]), world: w.matrixWorld }));
  const bodies = [kart.hull, kart.frame].map((p) => ({ ...p, world: model.body.matrixWorld }));
  const rest: Float32Array[] = [];
  for (const posed of [false, true]) {
    if (posed) pose(model);
    model.root.updateMatrixWorld(true);
    let k = 0;
    wheels.forEach((w, i) => {
      for (const b of bodies) {
        for (const [a, c] of [[w, b], [b, w]] as const) {
          if (!posed) deepest(a, c, undefined, undefined, (rest[k++] = new Float32Array(a.points.length / 3)));
          else if (deepest(a, c, undefined, rest[k++]) > worst.depth) Object.assign(worst, { depth: hit.depth, wheel: i, at: [hit.x, hit.y, hit.z] });
        }
      }
    });
  }
  return worst;
}
