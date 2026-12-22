/**
 * The inside of the Palm Plaza mall: what fills the hall between and above the roads.
 *
 *   - the ATRIUM TOWER in the middle of the hall: three ring balconies round a drum of shops, rising from a pond to the
 *     roof, three glass lifts, a slowly turning swirl of paper leaves, a glass dome on top. It is in sight from almost
 *     every indoor stretch, so you always know where you are.
 *   - SKY BRIDGES: from the upper floor to the tower, and from the tower over the garden road to the north wall.
 *   - FEATURE WALLS where the road points at an outer wall for a long time: a great aquarium at the end of the upper floor,
 *     a hanging garden with two waterfalls ahead of the down escalators and the lower route.
 *   - PAVILIONS: four blocks of balconied shops with roof terraces (one with a pool) that break up the hall.
 *   - GALLERIES along the outer walls: a balcony above each row of shops, with columns, planters and people.
 *   - BANNERS from the roof beams beside the road, a food court and big palms round the pond, inlaid floor rings.
 *
 * Nothing here is solid; mallWorld.test.ts checks that no triangle enters the space over a road or hides the road ahead.
 */
import * as THREE from 'three';
import type { Track } from '../../sim/track';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { fromArrays, matrix, merge, paint } from './geo';
import { boxPart } from './parts';
import type { WallPoint } from './mallShell';
import { rand } from './mallStyle';
import { C, flowerBed, instanceCells, Kit, kiosk, parasol, roadGuard, seesDeepInside, Shoppers, tint, trailing, ViewZone, type KitMaterials, type Stroll } from './mallKit';

/** Middle of the atrium tower. */
export const TOWER = { x: 225, z: -160 };
/** Radius of the drum of shops, of the ring balconies and of the pond (m). */
const DRUM_R = 8;
const RING_R = 17;
const POND_R = 23;
/** Lifts run just outside the balconies. */
const LIFT_R = RING_R + 2.6;
/** Directions (radians from +x towards +z) in which the sky bridges leave the tower: to the upper floor, to the north wall. */
const NORTH_WALL = { x: 272, z: -348 };
const BRIDGES = [Math.PI / 2, Math.atan2(NORTH_WALL.z - TOWER.z, NORTH_WALL.x - TOWER.x)];
/** Heights of the balconies: the middle one is level with the mall's upper floor. */
const floors = (upper: number) => [6.4, upper, upper + 7];

/** The aquarium on the east wall and the hanging garden on the north wall: middle and width (m). */
const TANK = { x: 451, z: -14, w: 92 };
const FALLS = { x: 372, z: -349, w: 84 };

export interface AtriumOptions {
  track: Track;
  mats: KitMaterials;
  /** Lit shopfronts (24 x 9 m per repeat), the pond's water, the planter palms' material and geometry. */
  shopfront: THREE.Material;
  /** Shopfront quads that other parts of the mall want in the same mesh (position, normal, uv). */
  fronts: THREE.BufferGeometry[];
  water: THREE.Material;
  palm: { geo: THREE.BufferGeometry; far: THREE.BufferGeometry; mat: THREE.Material };
  /** Solid stretches of the outer walls (buildShell). */
  walls: WallPoint[][];
  upper: number;
  roofY: number;
  /** Is this stretch of road (by distance) lined with banners? */
  bannered: (s: number, y: number) => boolean;
}

/** A fish about 2.4 m long, facing +z (white: the instance colour dyes it). */
function fishGeometry(): THREE.BufferGeometry {
  const body = new THREE.SphereGeometry(1, 8, 5).deleteAttribute('uv').scale(1, 0.55, 1);
  const tail = fromArrays([0, 0, -0.8, 0, 0.6, -1.7, 0, -0.6, -1.7, 0, 0, -0.8, 0, 0.6, -1.7, 0, -0.6, -1.7], [0, 1, 2, 3, 5, 4]);
  return merge([
    paint(body, (p) => tint('#ffffff', 0.7 + 0.35 * p.y + (Math.abs(p.z - 0.2) < 0.16 ? -0.35 : 0.1))),
    paint(tail, () => tint('#ffffff', 0.85)),
    boxPart(0, 0.12, 0.62, 1.4, 0.16, 0.16, tint('#1c2a4a')),
  ]);
}

export class MallAtrium {
  readonly group = new THREE.Group();
  private readonly people: Shoppers;
  private readonly lifts: THREE.Group[] = [];
  private readonly swirl = new THREE.Group();
  private readonly fish: THREE.InstancedMesh;
  private readonly upper: number;

  constructor(o: AtriumOptions) {
    this.group.name = 'mall-atrium';
    this.upper = o.upper;
    const { track, mats, roofY, upper } = o;
    const blocks = roadGuard(track);
    const rnd = rand(77);
    const kit = new Kit(); // tower, bridges and floor: the middle of the hall
    const edge = new Kit(); // galleries and banners: round the outside
    const strolls: Stroll[] = [];
    const falls: THREE.BufferGeometry[] = []; // moving water: the pond and the indoor falls
    const S = track.samples;
    const T = TOWER;
    const F = floors(upper);
    const accents = [C.coral, C.teal, C.lemon, C.pink];
    const ringWalk = (x: number, y: number, z: number, r: number, n: number) => {
      for (let k = 0; k < n; k++) strolls.push({ a: [x, y, z], b: [x, y, z], r: r + rnd() * 1.6, speed: (rnd() < 0.5 ? -1 : 1) * (0.8 + rnd() * 0.6), phase: (k / n) * 6.28 + rnd() });
    };

    // ---- Floor: rings and rays of coloured stone round the pond ------------------------------------------------------------
    const disc = (r0: number, r1: number, y: number, color: string) => kit.add(new THREE.RingGeometry(r0, r1, 56, 1).rotateX(-Math.PI / 2).translate(T.x, y, T.z), color);
    disc(POND_R, 47, 0.02, '#f3dcb4');
    disc(28, 29.4, 0.05, C.teal);
    disc(37, 38, 0.05, C.coral);
    disc(45, 47, 0.05, C.teal);
    for (let k = 0; k < 16; k++) {
      const a = ((k + 0.5) / 16) * Math.PI * 2;
      kit.add(new THREE.PlaneGeometry(1.3, 7).rotateX(-Math.PI / 2).translate(0, 0.05, 33.2).rotateY(a).translate(T.x, 0, T.z), k % 2 ? C.lemon : '#e59a6a');
    }

    // ---- The tower -------------------------------------------------------------------------------------------------------
    kit.lathe(T.x, T.z, [[POND_R + 0.9, 0], [POND_R + 0.9, 0.9], [POND_R - 0.3, 0.9], [POND_R - 0.3, 0.3]], 40, C.white);
    const pond = new THREE.CircleGeometry(POND_R, 40).rotateX(-Math.PI / 2).translate(T.x, 0.45, T.z);
    const puv = pond.getAttribute('uv') as THREE.BufferAttribute;
    for (let i = 0; i < puv.count; i++) puv.setXY(i, puv.getX(i) * 6, puv.getY(i) * 6);
    falls.push(pond);
    kit.lathe(T.x, T.z, [[13, 0.3], [12.4, 1.1], [9.4, 1.5], [DRUM_R, 1.5]], 28, C.leaf);
    // Everything that wears the lit shopfront texture (24 x 9 m per repeat) becomes one mesh.
    const fronts = o.fronts;
    const levels = [1.2, ...F, roofY];
    for (let k = 0; k + 1 < levels.length; k++) {
      const [y0, y1] = [levels[k], levels[k + 1]];
      const g = new THREE.CylinderGeometry(DRUM_R, DRUM_R, y1 - y0 - 0.7, 32, 1, true).translate(T.x, (y0 + y1 - 0.7) / 2, T.z);
      const uv = g.getAttribute('uv') as THREE.BufferAttribute;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 2 + k * 0.3, uv.getY(i));
      fronts.push(g);
    }
    F.forEach((y, k) => {
      const r = RING_R - (k === 2 ? 2.5 : 0); // the top balcony steps back
      kit.lathe(T.x, T.z, [[DRUM_R, y - 0.7], [r, y - 0.7], [r + 0.3, y - 0.1], [r + 0.3, y], [DRUM_R, y]], 40, k === 1 ? '#ffe9c4' : C.white);
      kit.lathe(T.x, T.z, [[r + 0.34, y - 0.62], [r + 0.42, y - 0.36]], 40, [C.coral, C.lemon, C.teal][k], 1.35);
      // Trailing plants over the edge, in arcs between the lifts.
      for (let j = 0; j < 6; j++) {
        const mid = ((j + 0.5) / 6) * Math.PI * 2 + 0.1;
        if (k === 1 && BRIDGES.some((b) => Math.cos(mid - b) > 0.75)) continue; // the bridges land here
        trailing(kit, (u) => {
          const a = ((j + 0.16 + 0.68 * u) / 6) * Math.PI * 2 + 0.1;
          return { x: T.x + Math.cos(a) * (r + 0.3), y, z: T.z + Math.sin(a) * (r + 0.3), nx: Math.cos(a), nz: Math.sin(a) };
        }, 2, j + k * 3);
      }
      kit.pane(new THREE.CylinderGeometry(r, r, 1.15, 40, 1, true).translate(T.x, y + 0.6, T.z));
      kit.add(new THREE.TorusGeometry(r, 0.07, 3, 40).rotateX(Math.PI / 2).translate(T.x, y + 1.2, T.z), '#dfe5ea');
      ringWalk(T.x, y, T.z, r - 3.4, 6);
    });
    for (let k = 0; k < 9; k++) {
      const a = (k / 9) * Math.PI * 2 + 0.12;
      kit.cyl(T.x + Math.cos(a) * 13, 0.3, T.z + Math.sin(a) * 13, 0.5, 0.42, roofY - 0.4, C.white, 8);
    }
    // The dome over the tower, outside on the roof: glass between cream ribs. The plaza sees it behind the sunrise fan.
    const dome = (a: number, r: number): [number, number] => [Math.cos(a) * r, roofY + 0.4 + Math.sin(a) * r * 0.72];
    const arc = [0, 1, 2, 3, 4, 5].map((k) => (k / 5) * (Math.PI / 2));
    const shell = new Kit();
    shell.lathe(T.x, T.z, arc.map((a) => dome(a, 27)), 28, C.aqua);
    for (let k = 0; k < 14; k++) {
      const t = (k / 14) * Math.PI * 2;
      for (let i = 0; i < 5; i++) {
        const [p, q] = [arc[i], arc[i + 1]].map((a) => {
          const [r, y] = dome(a, 27.3);
          return new THREE.Vector3(T.x + Math.cos(t) * r, y, T.z + Math.sin(t) * r);
        });
        shell.beam(p, q, 0.7, 0.5, C.white);
      }
    }
    shell.cyl(T.x, roofY + 19.6, T.z, 0.5, 0.05, 9, '#ffc94f', 6);

    // Lift shafts (two rails each) and the cars.
    for (let k = 0; k < 3; k++) {
      const a = (k / 3) * Math.PI * 2 + 0.1; // (clear of both bridges)
      const [cx, cz] = [T.x + Math.cos(a) * LIFT_R, T.z + Math.sin(a) * LIFT_R];
      for (const s of [-1, 1]) kit.box(cx - Math.sin(a) * 1.9 * s, 0.4, cz + Math.cos(a) * 1.9 * s, 0.35, F[2] + 5, 0.35, '#dfe5ea', -a);
      for (const y of F) kit.box(T.x + Math.cos(a) * (RING_R - 0.4), y - 0.4, T.z + Math.sin(a) * (RING_R - 0.4), 5, 0.4, 3, C.white, -a);
      const car = new Kit();
      car.cyl(0, 0, 0, 1.7, 1.7, 0.3, accents[k], 12);
      car.cyl(0, 3, 0, 1.75, 1.2, 0.7, accents[k], 12);
      car.cyl(0, 2.8, 0, 1.6, 1.6, 0.16, '#fff0c4', 12, 1.7);
      car.pane(new THREE.CylinderGeometry(1.62, 1.62, 2.6, 12, 1, true).translate(0, 1.6, 0));
      // Two passengers.
      for (const [x, c] of [[-0.5, C.navy], [0.55, C.coral]] as const) {
        car.cyl(x, 0.3, 0.2 * x, 0.32, 0.18, 1.2, c, 5);
        car.cyl(x, 1.55, 0.2 * x, 0.2, 0.2, 0.4, '#c98d66', 5);
      }
      const lift = car.build(mats, 'lift');
      lift.position.set(cx, 1, cz);
      this.lifts.push(lift);
    }

    // The swirl: folded paper leaves on a helix round the upper tower, turning slowly.
    {
      const N = 44;
      const leaf = fromArrays([0, 0, -1.9, 0.75, 0.3, 0, 0, 0, 1.9, -0.75, 0.3, 0], [0, 2, 1, 0, 3, 2]);
      paint(leaf, () => tint('#ffffff'));
      const leaves = new THREE.InstancedMesh(leaf, new THREE.MeshStandardMaterial({ roughness: 0.6, side: THREE.DoubleSide }), N);
      for (let k = 0; k < N; k++) {
        const u = k / (N - 1);
        const a = u * Math.PI * 5;
        const r = 27.5 - 4.5 * u;
        leaves.setMatrixAt(k, matrix(Math.cos(a) * r, upper + 9 + u * 6.5, Math.sin(a) * r, 1.15, 1.15, 1.15, -a + 0.3, 0.25 * Math.sin(k), 0.5));
        leaves.setColorAt(k, tint(C.coral).lerp(tint(C.lemon), Math.min(1, u * 2)).lerp(tint(C.aqua), Math.max(0, u * 2 - 1)));
      }
      this.swirl.add(leaves);
      this.swirl.position.set(T.x, 0, T.z);
    }

    // ---- Sky bridges --------------------------------------------------------------------------------------------------------
    const bridge = (a: THREE.Vector3, b: THREE.Vector3, w: number, color: string) => {
      const dir = b.clone().sub(a).normalize();
      const side = new THREE.Vector3(-dir.z, 0, dir.x);
      const len = a.distanceTo(b);
      const at = (u: number, s: number, h: number) => a.clone().addScaledVector(dir, len * u).addScaledVector(side, (s * w) / 2).add(new THREE.Vector3(0, h, 0));
      kit.beam(at(0, 0, -0.35), at(1, 0, -0.35), w, 0.7, '#ffe9c4');
      for (const s of [-1, 1]) {
        kit.beam(at(0, s, -0.3), at(1, s, -0.3), 0.3, 0.95, color);
        kit.beam(at(0, s, 1.15), at(1, s, 1.15), 0.12, 0.1, '#dfe5ea');
        const [p, q, r, t] = [at(0, s, 0.1), at(1, s, 0.1), at(0, s, 1.1), at(1, s, 1.1)];
        const g = fromArrays([p, q, r, t].flatMap((v) => v.toArray()), [0, 1, 2, 1, 3, 2]);
        kit.pane(g);
        // Planters along the rail.
        for (let u = 0.12; u < 0.95; u += 9 / len) kit.beam(at(u, s * 0.86, 0.3), at(u + 3.4 / len, s * 0.86, 0.3), 0.7, 0.8, C.leaf);
      }
      // Hoops over the walkway, in the wayfinding accents.
      for (let k = 1; k < Math.round(len / 13); k++) {
        const c = at(k / Math.round(len / 13), 0, 0);
        kit.add(new THREE.TorusGeometry(w / 2 + 0.2, 0.16, 4, 14, Math.PI).applyMatrix4(matrix(c.x, c.y, c.z, 1, 1, 1, Math.atan2(dir.x, dir.z))), color, undefined, 1.05);
      }
      const n = Math.round(len / 13);
      for (let k = 0; k < n; k++) {
        const s = (rnd() - 0.5) * 0.9;
        const [p, q] = [at(0.03, s, 0), at(0.97, s, 0)];
        strolls.push({ a: [p.x, p.y, p.z], b: [q.x, q.y, q.z], speed: 0.8 + rnd() * 0.8, phase: rnd() });
      }
    };
    const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
    // From the upper floor's edge (main road at x = 225 is near z = 0, its slab reaches about 30 m), and over the garden.
    bridge(V(T.x, upper - 0.06, -27), V(T.x, upper - 0.06, T.z + RING_R - 0.5), 7, C.teal);
    const n = V(NORTH_WALL.x, upper - 0.06, NORTH_WALL.z).sub(V(T.x, upper - 0.06, T.z)).normalize();
    bridge(V(T.x, upper - 0.06, T.z).addScaledVector(n, RING_R - 0.5), V(NORTH_WALL.x, upper - 0.06, NORTH_WALL.z), 7, C.coral);

    // ---- The food court round the pond: stalls, parasols, big palms ------------------------------------------------------------
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2 + 0.28;
      kiosk(kit, T.x + Math.cos(a) * 42, 0, T.z + Math.sin(a) * 42, accents[k % 4]);
    }
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2;
      parasol(kit, T.x + Math.cos(a) * (32 + (k % 2) * 3), 0.05, T.z + Math.sin(a) * (32 + (k % 2) * 3), accents[(k * 3) % 4]);
    }
    ringWalk(T.x, 0.05, T.z, 25.6, 8);
    ringWalk(T.x, 0.05, T.z, 38.6, 12);
    const palmAt: THREE.Matrix4[] = [];
    const palm = (x: number, y: number, z: number, k: number) => palmAt.push(matrix(x, y, z, k, k * (0.95 + rnd() * 0.2), k, rnd() * 6.3));
    for (let k = 0; k < 9; k++) {
      const a = (k / 9) * Math.PI * 2 + 0.6;
      const r = k % 3 ? 50.5 : 26.5;
      palm(T.x + Math.cos(a) * r, 0, T.z + Math.sin(a) * r, 1.55);
    }

    // ---- Pavilions: balconied shops with a terrace on top ------------------------------------------------------------------------
    const pavilion = (x: number, z: number, w: number, d: number, storeys: number, color: string, pool: boolean) => {
      const h = 6.1;
      for (let k = 0; k < storeys; k++) {
        const y = k * h;
        const s = k === 2 ? 0.72 : 1; // the third storey steps back behind its own terrace
        for (let f = 0; f < 4; f++) {
          const [len, off] = f % 2 ? [d * s, (w * s) / 2] : [w * s, (d * s) / 2];
          const g = new THREE.PlaneGeometry(len, h - 0.4).translate(0, (h - 0.4) / 2, off).rotateY((f * Math.PI) / 2).translate(x, y, z);
          const uv = g.getAttribute('uv') as THREE.BufferAttribute;
          const rep = Math.max(1, Math.round((len / 16.5) * 3)) / 3; // whole shops only
          for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * rep + (f + k) / 3, uv.getY(i));
          fronts.push(g);
        }
        const top = y + h;
        const [ow, od] = [w * s + 3.4, d * s + 3.4];
        kit.box(x, top - 0.5, z, ow, 0.5, od, C.white);
        kit.box(x, top - 0.62, z, ow - 0.6, 0.16, od - 0.6, '#ffd98a', 0, 1.3);
        for (const side of [-1, 1]) {
          for (const [bx, bz, bw, bd] of [[side * (ow / 2), 0, 0.12, od], [0, side * (od / 2), ow, 0.12]]) {
            kit.box(x + bx, top - 0.5, z + bz, bw + 0.14, 0.62, bd + 0.14, color);
            kit.box(x + bx, top + 1.05, z + bz, bw, 0.1, bd, '#dfe5ea');
            kit.pane(new THREE.BoxGeometry(Math.max(0.02, bw - 0.1), 1, Math.max(0.02, bd - 0.1)).translate(x + bx, top + 0.55, z + bz));
          }
          const n = Math.round(ow / 9);
          for (let j = 0; j < n; j++) trailing(kit, (u) => ({ x: x - ow / 2 + ((j + 0.15 + 0.7 * u) / n) * ow, y: top, z: z + side * (od / 2 + 0.2), nx: 0, nz: side }), 1.6, j + k, 5);
        }
        strolls.push({ a: [x - ow / 2 + 1.2, top, z + od / 2 - 1], b: [x + ow / 2 - 1.2, top, z + od / 2 - 1], speed: 0.9, phase: rnd() });
        strolls.push({ a: [x + ow / 2 - 1, top, z - od / 2 + 1.2], b: [x + ow / 2 - 1, top, z + od / 2 - 1.2], speed: 1.1, phase: rnd() });
      }
      const top = storeys * h;
      const s = storeys > 2 ? 0.72 : 1;
      if (pool) {
        kit.box(x, top - 0.1, z, w * 0.62, 0.5, d * 0.5, C.white);
        kit.box(x, top + 0.3, z, w * 0.62 - 1.6, 0.14, d * 0.5 - 1.6, '#55d8ea', 0, 0.95);
      } else flowerBed(kit, x, top, z, Math.min(w, d) * 0.22, color);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        if (sx * sz > 0) parasol(kit, x + sx * w * s * 0.38, top, z + sz * d * s * 0.36, color);
        else palm(x + sx * w * s * 0.38, top, z + sz * d * s * 0.36, 0.85);
      }
    };
    pavilion(284, -82, 26, 36, 2, C.coral, true);
    pavilion(180, -84, 24, 34, 3, C.teal, false);
    pavilion(290, -238, 24, 26, 3, C.lemon, false);
    pavilion(178, -240, 24, 24, 2, C.coral, false);

    // Planted beds, palms and stalls on the open floor beside the lower route and under the escalators.
    const beds: [number, number, number][] = [[312, -118, 5], [296, -142, 6], [288, -178, 5], [298, -200, 4.5], [362, -74, 4.5], [363, -92, 4], [363, -110, 5], [362, -130, 4], [361, -150, 5], [358, -172, 5], [352, -200, 6], [358, -222, 6], [364, -246, 5], [436, -132, 5], [438, -176, 5], [436, -226, 6], [434, -268, 6], [424, -306, 6], [320, -330, 5], [200, -62, 4.5], [246, -76, 5], [252, -222, 5], [205, -262, 4.5]];
    beds.forEach(([x, z, r], k) => {
      if (blocks(x, z, r, 0, 2)) return;
      flowerBed(kit, x, 0, z, r, accents[k % 4]);
      if (!blocks(x, z, 5, 0, 11)) palm(x, 0.6, z, 1.15 + (k % 3) * 0.2);
    });
    for (const [k, z] of [-154, -201, -247, -288].entries()) kiosk(kit, 437, 0, z, accents[(k + 1) % 4]);
    for (let k = 0; k < 6; k++) strolls.push({ a: [443 - (k % 2) * 12, 0, -130], b: [441 - (k % 2) * 12, 0, -318], speed: 0.9 + 0.1 * k, phase: k / 6 });

    // ---- Feature walls ---------------------------------------------------------------------------------------------------------------
    {
      // The aquarium: water that brightens towards the surface, sand and corals along the bottom, a white frame.
      const { x, z, w } = TANK;
      const [y0, y1] = [upper - 1, roofY - 1.2];
      const water = new THREE.PlaneGeometry(w, y1 - y0, 6, 5).rotateY(-Math.PI / 2).translate(x, (y0 + y1) / 2, z);
      edge.add(paint(water, (p) => tint('#0c5f8e').lerp(tint('#6fe3ea'), ((p.y - y0) / (y1 - y0)) ** 1.5)), null, undefined, 1);
      edge.box(x - 0.3, y0, z, 1.4, 1.5, w, '#e9cf9a');
      for (let k = 0; k < 15; k++) {
        const cz = z - w / 2 + 4 + k * 6.1;
        const h = 2 + rnd() * 4;
        for (const lean of [-0.35, 0, 0.4]) edge.add(new THREE.ConeGeometry(0.75, h, 5).translate(0, h / 2, 0).rotateX(lean), [C.coral, C.pink, C.lemon, '#a98be0'][k % 4], matrix(x - 0.6, y0 + 1.2, cz + lean * 2));
      }
      for (const [y, h] of [[y0 - 0.8, 1], [y1, 1.2]]) edge.box(x - 0.6, y, z, 2.2, h, w + 2, C.white);
      for (let k = 0; k <= 4; k++) edge.box(x - 0.6, y0, z - w / 2 + (k * w) / 4, 1.7, y1 - y0, 0.9, C.white);
    }
    {
      // The hanging garden: a patchwork of plants up the whole wall, two falls into a long pool, a golden sun between them.
      const { x, z, w } = FALLS;
      const h = roofY - 1.5;
      const wall = new THREE.PlaneGeometry(w, h, 36, 13).translate(x, h / 2, z);
      const pos = wall.getAttribute('position');
      for (let i = 0; i < pos.count; i++) pos.setZ(i, z + 0.4 + 1.5 * Math.abs(Math.sin(pos.getX(i) * 0.9 + pos.getY(i) * 0.35) * Math.sin(pos.getY(i) * 0.8 + pos.getX(i) * 0.21)));
      wall.computeVertexNormals();
      // Drifts of light and dark green with blossom where three slow waves meet: planted by the armful, not tile by tile.
      edge.add(paint(wall, (p) => {
        const drift = 0.5 + 0.5 * Math.sin(p.x * 0.19 + 1.4 * Math.sin(p.y * 0.3));
        const bloom = Math.sin(p.x * 0.33 + 2) * Math.sin(p.y * 0.55 + p.x * 0.12) * Math.sin(p.x * 1.9);
        return bloom > 0.42 ? tint(drift > 0.5 ? C.pink : C.lemon) : tint('#1f7a48').lerp(tint('#86cf62'), drift).multiplyScalar(0.72 + 0.22 * (p.z - z));
      }), null);
      for (const s of [-1, 1]) {
        const f = new THREE.PlaneGeometry(9, h - 3, 1, 1).translate(x + s * 24, (h - 3) / 2 + 0.3, z + 2.2);
        const uv = f.getAttribute('uv') as THREE.BufferAttribute;
        for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 1.2, uv.getY(i) * 2.6);
        falls.push(f);
        edge.box(x + s * 24, h - 3.2, z + 1.6, 11, 1.2, 3, C.cream);
      }
      const pool = new THREE.PlaneGeometry(w - 4, 9).rotateX(-Math.PI / 2).translate(x, 0.5, z + 6.5);
      const uv = pool.getAttribute('uv') as THREE.BufferAttribute;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 14, uv.getY(i) * 1.6);
      falls.push(pool);
      edge.box(x, 0, z + 11.4, w - 2, 0.95, 1, C.white);
      for (const s of [-1, 1]) edge.box(x + s * (w / 2 - 1.5), 0, z + 6.4, 1, 0.95, 10.8, C.white);
      const sun: [number, number, string, number][] = [[7.4, 0, C.coral, 0.9], [5.6, 0.3, C.lemon, 1.1], [3.4, 0.6, C.white, 1.1]];
      for (const [r, out, color, glow] of sun) edge.add(new THREE.CylinderGeometry(r, r, 0.6, 24).rotateX(Math.PI / 2).translate(x, 17, z + 2 + out), color, undefined, glow);
    }
    const palms = instanceCells(o.palm.geo, o.palm.far, o.palm.mat, palmAt.map((m) => [m]), { cell: 120, swap: 40, reach: 330 });

    // ---- Halo lamps: big rings of light under the roof, over the middle of the road (well above the tallest jump) -------------------
    for (let i = Math.round(48 / track.spacing); i < S.length; i += Math.round(62 / track.spacing)) {
      const p = S[i];
      if (!o.bannered(p.s, p.y)) continue;
      const y = Math.max(p.y + 11, roofY - 9);
      for (const [r, up, color] of [[6.2, 0, C.coral], [4.2, 1.7, C.lemon], [2.2, 3.2, C.aqua]] as const) {
        edge.lathe(p.x, p.z, [[r - 0.35, y + up], [r, y + up], [r, y + up + 0.55]], 18, color);
        edge.lathe(p.x, p.z, [[r - 0.35, y + up + 0.55], [r - 0.35, y + up]], 18, '#ffedc0', 1.5);
      }
      for (let k = 0; k < 3; k++) {
        const a = (k / 3) * Math.PI * 2;
        edge.beam(V(p.x + Math.cos(a) * 6, y + 0.5, p.z + Math.sin(a) * 6), V(p.x, roofY, p.z), 0.07, 0.07, '#7d8590');
      }
    }

    // ---- Galleries along the outer walls ------------------------------------------------------------------------------------
    // One balcony above the ground-floor shops and one above the upper row, wherever that leaves the roads their headroom.
    const feature = (p: WallPoint) => (p.x > 440 && Math.abs(p.z - TANK.z) < TANK.w / 2 + 3) || (p.z < -340 && Math.abs(p.x - FALLS.x) < FALLS.w / 2 + 3);
    for (const run of o.walls) {
      for (const [y, depth, color] of [[9.1, 4.2, C.teal], [upper + 9.1, 3.2, C.coral]] as const) {
        let k = 0;
        while (k + 1 < run.length) {
          // The longest free stretch from here.
          const free = (p: WallPoint) => !feature(p) && !blocks(p.x + p.nx * depth, p.z + p.nz * depth, 2.6, y - 1.6, y + 2.6);
          if (!free(run[k])) {
            k++;
            continue;
          }
          let e = k;
          while (e + 1 < run.length && free(run[e + 1])) e++;
          if (e - k >= 3) {
            const [a, b] = [run[k], run[e]];
            const at = (p: WallPoint, d: number, h: number) => V(p.x + p.nx * d, y + h, p.z + p.nz * d);
            edge.beam(at(a, depth / 2, -0.25), at(b, depth / 2, -0.25), depth, 0.5, C.white);
            edge.beam(at(a, depth + 0.1, -0.15), at(b, depth + 0.1, -0.15), 0.25, 1, color);
            edge.beam(at(a, depth, 1.1), at(b, depth, 1.1), 0.12, 0.1, '#dfe5ea');
            edge.beam(at(a, depth - 0.5, -0.62), at(b, depth - 0.5, -0.62), 0.3, 0.12, '#ffe2a6', 1.6); // a strip of light over the shops
            const [p, q] = [at(a, depth, 0), at(b, depth, 0)];
            edge.pane(fromArrays([p.x, y, p.z, q.x, y, q.z, p.x, y + 1.1, p.z, q.x, y + 1.1, q.z], [0, 1, 2, 1, 3, 2]));
            for (let j = k + 1; j < e; j += 3) {
              // Planter with a trailing skirt of leaves; every other one with a column under it.
              const w = run[j];
              trailing(edge, (u) => ({ x: w.x + w.nx * (depth + 0.25) + w.nz * (u - 0.5) * 6.5, y, z: w.z + w.nz * (depth + 0.25) - w.nx * (u - 0.5) * 6.5, nx: w.nx, nz: w.nz }), 1.7, j, 5);
              if (y < upper && j % 2) edge.cyl(w.x + w.nx * (depth - 0.4), 0, w.z + w.nz * (depth - 0.4), 0.4, 0.4, y - 0.4, C.white, 7);
            }
            if (e - k > 8) for (let j = 0; j < (e - k) / 9; j++) {
              const [s, t] = [at(a, depth - 1.7, 0), at(b, depth - 1.7, 0)];
              strolls.push({ a: [s.x, y, s.z], b: [t.x, y, t.z], speed: 0.8 + rnd() * 0.7, phase: rnd() });
            }
          }
          k = e + 1;
        }
      }
    }

    // ---- Banners from the roof beams, in pairs beside the road ----------------------------------------------------------------
    const every = Math.round(34 / track.spacing);
    for (let i = Math.round(every / 2); i < S.length; i += every) {
      const p = S[i];
      if (!o.bannered(p.s, p.y)) continue;
      for (const side of [-1, 1]) {
        const d = side * (track.def.width / 2 + 6.5);
        const [x, z] = [p.x + p.rx * d, p.z + p.rz * d];
        const y = Math.max(p.y + 11, roofY - 13);
        if (blocks(x, z, 2, y - 2, roofY, 0)) continue;
        this.banner(edge, x, y, roofY - 0.4, z, p.heading, i / every + (side > 0 ? 1 : 0));
      }
    }

    this.people = new Shoppers(strolls, mats.solid);
    const inside = new ViewZone((x, _y, z) => x > 76 || (x > -40 && z > -70));
    const arcade = new THREE.Mesh(mergeGeometries(fronts)!, o.shopfront);
    arcade.name = 'shopfronts';
    const pools = new THREE.Mesh(mergeGeometries(falls)!, o.water);
    pools.name = 'pools';
    this.fish = new THREE.InstancedMesh(fishGeometry(), mats.solid, 26);
    for (let k = 0; k < 26; k++) this.fish.setColorAt(k, tint(['#ffb347', '#ff7f6e', '#fff1c9', '#8fe8dd'][k % 4]));
    this.fish.frustumCulled = false;
    inside.put(edge.build(mats, 'edge'));
    const deep = new ViewZone(seesDeepInside);
    deep.put(kit.build(mats, 'hall'), arcade, pools, ...palms, this.fish, this.people.mesh, this.swirl, ...this.lifts);
    this.group.add(inside, deep, shell.build(mats, 'dome'));
    this.update(0);
  }

  /** A long cloth with a swallow tail, a sun disc and two waves, hung from the roof on a rod. */
  private banner(kit: Kit, x: number, y: number, top: number, z: number, heading: number, k: number): void {
    const [cloth, mark] = [[C.coral, C.lemon], [C.teal, C.white], [C.lemon, C.coral], ['#fff3dc', C.teal]][Math.floor(k) % 4];
    const h = Math.min(8.5, top - y - 0.8);
    const m = matrix(x, y, z, 1, 1, 1, heading);
    const sheet = (pts: [number, number][], tris: number[], color: string, dz: number) => {
      // Both faces, a hair apart, so the emblem shows from either direction.
      for (const s of [-1, 1]) {
        const g = fromArrays(pts.flatMap(([px, py]) => [px * -s, py, -dz * s]), tris);
        kit.add(g, color, m, 0.98);
      }
    };
    sheet([[-1.35, h], [1.35, h], [1.35, 0], [0, 1.1], [-1.35, 0]], [0, 4, 3, 0, 3, 1, 1, 3, 2], cloth, 0.03);
    const disc: [number, number][] = [[0, h * 0.62]];
    for (let j = 0; j <= 10; j++) disc.push([Math.cos((j / 10) * 6.283) * 0.8, h * 0.62 + Math.sin((j / 10) * 6.283) * 0.8]);
    sheet(disc, Array.from({ length: 10 }, (_, j) => [0, j + 1, j + 2]).flat(), mark, 0.06);
    for (const yy of [h * 0.36, h * 0.26]) sheet([[-1.35, yy + 0.3], [1.35, yy + 0.3], [1.35, yy], [-1.35, yy]], [0, 3, 2, 0, 2, 1], mark, 0.06);
    kit.add(new THREE.BoxGeometry(3.1, 0.14, 0.14).translate(0, h, 0), '#dfe5ea', m);
    kit.add(new THREE.BoxGeometry(0.05, top - y - h, 0.05).translate(0, h + (top - y - h) / 2, 0), '#7d8590', m);
  }

  update(time: number): void {
    this.people.update(time);
    this.swirl.rotation.y = time * 0.09;
    // Fish cross the tank to and fro at their own depth; two big slow ones among many small ones.
    for (let k = 0; k < this.fish.count; k++) {
      const big = k < 2;
      const half = TANK.w / 2 - (big ? 9 : 4);
      const a = time * (big ? 0.07 : 0.12 + (k % 5) * 0.03) + k * 2.4;
      const size = big ? 3.4 : 0.8 + (k % 4) * 0.35;
      const y = this.upper + 4.5 + ((k * 37) % 10) + 0.5 * Math.sin(time * 0.6 + k);
      this.fish.setMatrixAt(k, matrix(TANK.x - 0.9, big ? this.upper + 7 + k * 4 : y, TANK.z + Math.sin(a) * half, 0.16 * size, size, size, Math.cos(a) > 0 ? 0 : Math.PI));
    }
    this.fish.instanceMatrix.needsUpdate = true;
    // Each lift rests at a floor, then glides to the next: 0, 1, 2, 3, 2, 1 ... on its own clock.
    const stops = [0.9, ...floors(this.upper)];
    const order = [0, 1, 2, 3, 2, 1];
    this.lifts.forEach((lift, k) => {
      const t = time / 7 + k * 2.3;
      const i = Math.floor(t);
      const u = Math.min(1, Math.max(0, (t - i - 0.3) / 0.7));
      const [a, b] = [stops[order[i % 6]], stops[order[(i + 1) % 6]]];
      lift.position.y = a + (b - a) * u * u * (3 - 2 * u);
    });
  }
}
