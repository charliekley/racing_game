/**
 * What surrounds the Palm Plaza mall. Everything is laid out for the views from the road (see docs/TRACKS.md):
 *
 *   near    the plaza's terraced garden with the golden palm sculpture and its water steps, the boardwalk with kiosks,
 *           parasols and strolling people, terraces that climb straight up from the parking deck
 *   middle  a monorail loop over the start straight and the deck, the hillside town, a cascade facing the deck's last
 *           turn, three hotels by the water, the pier, sails, the sunrise fan over the mall's doors
 *   far     palm hills all round, the headland with its lighthouse, islands in the haze, a blimp
 *
 * Nothing here is solid and nothing may enter the space over a road: mallWorld.test.ts checks every triangle.
 * Coordinates: x runs east (the start straight's direction), z south; the mall is at x > 78, the bay at z > 62.
 */
import * as THREE from 'three';
import type { Track } from '../../sim/track';
import { fromArrays, latheGeo, matrix, merge, paint, tubeGeo } from './geo';
import { boxPart } from './parts';
import { rand } from './mallStyle';
import { C, flowerBed, farPalmGeometry, instanceCells, Kit, kiosk, parasol, roadGuard, Shoppers, tint, ViewZone, type KitMaterials, type Stroll } from './mallKit';

/** The waterline (m) and where the sea wall runs (z). */
const SEA = -1.1;
const QUAY = 62;
/** The hotels stand on a wider quay east of this x. */
const EAST_QUAY = { x0: 150, x1: 500, z1: 122 };
/** The flat ground west of the mall that the terraces wrap round. */
const CORE = { x0: -190, x1: 78, z0: -190 };
/** Middle of the garden in the plaza (the golden palm). */
export const GARDEN = { x: -34, z: -66 };

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const smooth = (a: number, b: number, v: number) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
/** Cheap rolling noise, about -1..1. */
const roll = (x: number, z: number) => 0.5 * Math.sin(x * 0.021 + z * 0.013 + 1.3) + 0.32 * Math.sin(z * 0.034 - x * 0.017) + 0.25 * Math.sin((x + z) * 0.051);

/** Terrace risers: distance from the flat ground (m) and the height of the tread above each. */
const STEPS: [number, number][] = [[5, 3.2], [19, 7], [34, 11.5], [51, 16.5], [70, 22]];
/** The natural slope above the terraces: distance, height, share of the noise. */
const SLOPE: [number, number, number][] = [[92, 24, 0.1], [125, 34, 0.5], [165, 46, 0.8], [215, 58, 1], [280, 66, 1], [360, 40, 0.6]];

/** The hill's height `d` metres out from the flat ground at (x, z); it sinks into the bay in the south. */
function hillAt(d: number, x: number, z: number): number {
  let y = 0;
  for (const [at, h] of STEPS) if (d >= at + 0.7) y = h;
  if (d > 72) {
    const k = SLOPE.findIndex(([at]) => at > d);
    const b = k < 0 ? SLOPE[SLOPE.length - 1] : SLOPE[k];
    const a = k > 0 ? SLOPE[k - 1] : k < 0 ? b : ([72, 22, 0] as const);
    const u = b === a ? 0 : (d - a[0]) / (b[0] - a[0]);
    y = a[1] + (b[1] - a[1]) * u + roll(x, z) * 20 * (a[2] + (b[2] - a[2]) * u);
  }
  const shore = smooth(-30, 58, z + 8 * roll(x * 2, z));
  return y * (1 - shore) - 3 * smooth(40, 75, z);
}

interface PathPoint { x: number; z: number; nx: number; nz: number }

/** The inner edge of the hills: along the deck's north side, round the corner, then down the west side to the bay. */
function hillPath(): PathPoint[] {
  const R = 30;
  const out: PathPoint[] = [];
  for (let x = CORE.x1; x > CORE.x0 + R; x -= 17) out.push({ x, z: CORE.z0, nx: 0, nz: -1 });
  for (let k = 0; k <= 7; k++) {
    const a = (k / 7) * (Math.PI / 2);
    out.push({ x: CORE.x0 + R - Math.sin(a) * R, z: CORE.z0 + R - Math.cos(a) * R, nx: -Math.sin(a), nz: -Math.cos(a) });
  }
  for (let z = CORE.z0 + R + 17; z < 95; z += 17) out.push({ x: CORE.x0, z, nx: -1, nz: 0 });
  return out;
}

/** A spot on the hillside: `along` = 0..1 of the path, `d` metres out. */
function onHill(path: PathPoint[], along: number, d: number): { x: number; y: number; z: number; ry: number } {
  const p = path[Math.min(path.length - 1, Math.round(along * (path.length - 1)))];
  const x = p.x + p.nx * d;
  const z = p.z + p.nz * d;
  return { x, y: hillAt(d, x, z), z, ry: Math.atan2(-p.nx, -p.nz) };
}

/** Terraces (crisp stone risers and planted treads) and the hills above them, as bands along the path. */
function hillGeometry(path: PathPoint[]): THREE.BufferGeometry {
  const rows: number[] = [0];
  for (const [at] of STEPS) rows.push(at, at + 0.75);
  rows.push(72.5, ...SLOPE.map(([at]) => at));
  const c = new THREE.Color();
  const parts: THREE.BufferGeometry[] = [];
  for (let r = 0; r + 1 < rows.length; r++) {
    const [d0, d1] = [rows[r], rows[r + 1]];
    const riser = d1 - d0 < 1;
    const pos: number[] = [];
    const idx: number[] = [];
    path.forEach((p, i) => {
      for (const d of [d0, d1]) {
        const x = p.x + p.nx * d;
        const z = p.z + p.nz * d;
        pos.push(x, hillAt(d, x, z) - (d === 0 ? 0.2 : 0), z);
      }
      if (i) idx.push(2 * i - 2, 2 * i - 1, 2 * i, 2 * i, 2 * i - 1, 2 * i + 1);
    });
    const g = fromArrays(pos, idx);
    parts.push(paint(g, (p, n) => {
      if (riser) return c.set(r % 4 === 1 ? '#efd9b2' : '#e3bd8d').multiplyScalar(0.92);
      const k = 0.5 + 0.5 * roll(p.x * 3, p.z * 3);
      c.set(d1 < 73 ? '#6fb54e' : '#5fa552').lerp(tint(d1 < 73 ? '#98cb5c' : '#2f7d4c'), k * 0.7);
      return c.multiplyScalar(0.8 + 0.2 * Math.max(0, n.y));
    }));
  }
  return merge(parts);
}

/** Ridges behind the mall (north and east), seen over its roof and through the glass: one long soft wall of hills. */
function ridgeGeometry(): THREE.BufferGeometry {
  const line: PathPoint[] = [];
  for (let x = 40; x < 470; x += 36) line.push({ x, z: -350, nx: 0, nz: -1 });
  for (let k = 0; k <= 6; k++) {
    const a = (k / 6) * (Math.PI / 2);
    line.push({ x: 470, z: -350, nx: Math.sin(a), nz: -Math.cos(a) });
  }
  for (let z = -316; z < 90; z += 36) line.push({ x: 470, z, nx: 1, nz: 0 });
  const rows: [number, number, number][] = [[14, -0.3, 0], [50, 12, 4], [105, 46, 14], [165, 78, 26], [230, 60, 22]];
  const pos: number[] = [];
  const idx: number[] = [];
  line.forEach((p, i) => {
    rows.forEach(([d, h, n], r) => {
      const x = p.x + p.nx * d;
      const z = p.z + p.nz * d;
      pos.push(x, (h + n * roll(x, z)) * (1 - smooth(0, 90, z)), z);
      if (i && r) {
        const a = (i - 1) * rows.length + r - 1;
        idx.push(a, a + rows.length, a + 1, a + rows.length, a + rows.length + 1, a + 1);
      }
    });
  });
  const c = new THREE.Color();
  return paint(fromArrays(pos, idx), (p) => c.set('#579f58').lerp(tint('#2d7450'), 0.5 + 0.5 * roll(p.x * 2.3, p.z * 2.3)));
}

/** A round island or headland: a lumpy dome that starts below the water. */
function island(x: number, z: number, r: number, h: number, seed: number, seg = 18): THREE.BufferGeometry {
  const g = latheGeo([[r * 1.12, SEA - 2], [r, SEA + 0.5], [r * 0.94, 2], [r * 0.7, h * 0.55], [r * 0.4, h * 0.88], [0, h]], seg, (a, t) => 1 + 0.16 * (1 - t) * Math.sin(a * 3 + seed) + 0.1 * Math.sin(a * 5 + seed * 2));
  const c = new THREE.Color();
  paint(g, (p) => c.set(p.y < 2.4 ? '#efdcae' : '#4f9b55').multiplyScalar(p.y < 2.4 ? 1 : 0.85 + 0.15 * Math.sin(p.x * 0.3 + p.z * 0.2)));
  return g.translate(x, 0, z);
}

/** Pastel houses and towers: window walls, a roof edge and a few things on the roof, so no two skylines match. */
function house(kit: Kit, rnd: () => number, x: number, y: number, z: number, w: number, h: number, d: number, color: string, ry: number): void {
  const base = y - 5; // (sunk: the slope must not show under the downhill side)
  kit.storeys(x, base, z, w, h + 5, d, color, ry);
  const top = y + h;
  const at = (dx: number, dz: number): [number, number] => [x + Math.cos(ry) * dx + Math.sin(ry) * dz, z - Math.sin(ry) * dx + Math.cos(ry) * dz];
  kit.box(x, top, z, w + 0.8, 0.7, d + 0.8, C.white, ry);
  const pick = rnd();
  const [ax, az] = at(w * 0.2, -d * 0.12);
  if (pick < 0.35) {
    // A smaller storey set back on the roof.
    kit.storeys(ax, top + 0.6, az, w * 0.5, 4, d * 0.6, C.cream, ry);
    kit.box(ax, top + 4.6, az, w * 0.5 + 0.8, 0.4, d * 0.6 + 0.8, C.coral, ry);
  } else if (pick < 0.65) {
    // A roof garden: hedge and a pergola.
    kit.box(ax, top + 0.6, az, w * 0.5, 1.1, d * 0.55, C.leaf, ry);
    const [px, pz] = at(-w * 0.28, 0);
    kit.box(px, top + 0.7, pz, w * 0.3, 2.4, d * 0.6, C.wood, ry);
  } else kit.cyl(ax, top + 0.6, az, 1.6, 1.6, 2.6, C.teal, 8); // a water tank
}

/** The golden palm: a 26 m sculpture of rings and swept leaves on top of the plaza's garden. */
function goldenPalm(kit: Kit, x: number, y: number, z: number): void {
  const H = 21;
  const spine = [0, 1, 2, 3, 4].map((k) => V(x + 2.6 * Math.sin((k / 4) * 1.4), y + (H * k) / 4, z));
  kit.add(tubeGeo(spine, [1.5, 1.15, 0.95, 0.85, 0.7], 10), '#f0b43a');
  for (let k = 1; k < 9; k++) {
    const u = k / 9;
    kit.add(new THREE.TorusGeometry(1.75 - 0.75 * u, 0.2, 5, 14).rotateX(Math.PI / 2).translate(x + 2.6 * Math.sin(u * 1.4), y + H * u, z), k % 2 ? C.teal : C.coral);
  }
  const top = spine[4];
  for (let k = 0; k < 9; k++) {
    const a = (k / 9) * Math.PI * 2 + 0.2;
    const [cx, cz] = [Math.cos(a), Math.sin(a)];
    const pos: number[] = [];
    const idx: number[] = [];
    const N = 7;
    for (let i = 0; i <= N; i++) {
      const u = i / N;
      const out = 11 * u;
      const rise = 5.2 * Math.sin(u * 2.35) - 3.2 * u * u;
      const half = 1.9 * Math.sin(Math.PI * Math.min(1, u * 0.94 + 0.05)) ** 0.8;
      // A V section: the midrib low, both edges raised, so every leaf catches the light twice.
      for (const s of [-1, 0, 1]) pos.push(top.x + cx * out - cz * half * s, top.y + rise + (s ? 0.75 * half * 0.6 : 0), top.z + cz * out + cx * half * s);
      if (i) for (const j of [0, 1]) {
        const p = (i - 1) * 3 + j;
        idx.push(p, p + 1, p + 3, p + 3, p + 1, p + 4);
        idx.push(p, p + 3, p + 1, p + 3, p + 4, p + 1);
      }
    }
    const g = fromArrays(pos, idx);
    // (Both faces share vertices, so the averaged normals cancel out: light the leaf from above.)
    const nor = g.getAttribute('normal');
    for (let i = 0; i < nor.count; i++) nor.setXYZ(i, cx * 0.35, 0.93, cz * 0.35);
    const c = new THREE.Color();
    kit.add(paint(g, (p) => c.set(k % 3 === 0 ? '#ffc23d' : k % 3 === 1 ? C.teal : C.coral).multiplyScalar(0.75 + 0.35 * Math.min(1, Math.hypot(p.x - top.x, p.z - top.z) / 9))), null);
  }
  kit.add(new THREE.SphereGeometry(1.5, 10, 7).translate(top.x, top.y + 0.6, top.z), '#ffc94f', undefined, 1.25);
}

/** The monorail's closed line: beam-top heights over its waypoints. It crosses the start straight and the parking deck. */
const LINE = new THREE.CatmullRomCurve3([
  V(40, 14.5, 41), V(56, 15.5, 6), V(56, 18, -36), V(42, 23, -86), V(28, 26, -150), V(-8, 28, -204), V(-86, 29.5, -224), V(-164, 30, -214),
  V(-212, 29, -158), V(-216, 25, -90), V(-208, 20, -24), V(-176, 16, 30), V(-112, 14, 45), V(-30, 14, 45),
], true, 'centripetal');
const TRAIN_CARS = 5;
const CAR_LEN = 8.4;

function monorail(kit: Kit, blocks: ReturnType<typeof roadGuard>): void {
  const N = 150;
  const pts = LINE.getSpacedPoints(N);
  const pos: number[] = [];
  const idx: number[] = [];
  const col: number[] = [];
  const section: [number, number][] = [[-0.75, 0], [0.75, 0], [0.55, -1.5], [-0.55, -1.5]];
  const c = new THREE.Color();
  pts.forEach((p, i) => {
    const q = pts[(i + 1) % N];
    const o = pts[(i - 1 + N) % N];
    const l = Math.hypot(q.x - o.x, q.z - o.z);
    const [rx, rz] = [-(q.z - o.z) / l, (q.x - o.x) / l];
    section.forEach(([d, h], k) => {
      pos.push(p.x + rx * d, p.y + h, p.z + rz * d);
      c.set(k < 2 ? '#fff7e6' : '#cdbba0');
      col.push(c.r, c.g, c.b);
      if (i) {
        const a = (i - 1) * 4;
        const b = i * 4;
        const n = (k + 1) % 4;
        idx.push(a + k, a + n, b + k, b + k, a + n, b + n);
      }
    });
  });
  const beam = fromArrays(pos, idx);
  beam.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  kit.add(beam, null);
  // Pylons where the ground below is free: slim trunks with a flared head, like the palms.
  for (let i = 0; i < N; i += 6) {
    const p = pts[i];
    if (blocks(p.x, p.z, 1.6, -2, p.y - 1.5, 3) || onDeckSlab(p.x, p.z)) continue;
    const y0 = p.x < CORE.x0 || p.z < CORE.z0 ? 0 : -0.1;
    kit.cyl(p.x, y0, p.z, 0.95, 0.7, p.y - 3.2 - y0, C.cream, 8);
    kit.cyl(p.x, p.y - 3.2, p.z, 0.7, 1.6, 1.7, C.teal, 8);
  }
}

/** The parking deck's slab reaches this far: pylons and palms must not poke up through the parked cars. */
const onDeckSlab = (x: number, z: number) => x > -150 && x < 90 && z > -188 && z < -114;

function trainCarGeometry(): THREE.BufferGeometry {
  return merge([
    boxPart(0, 1.75, 0, 2.7, 1.1, CAR_LEN - 0.7, tint(C.coral)),
    boxPart(0, 2.75, 0, 2.5, 1.0, CAR_LEN - 0.9, tint('#223452'), 0, 1),
    boxPart(0, 3.4, 0, 2.3, 0.35, CAR_LEN - 1.1, tint(C.white)),
    boxPart(0, 1.0, 0, 2.2, 0.45, CAR_LEN - 1.4, tint(C.white)),
    ...[-2.4, 0, 2.4].map((z) => boxPart(0, 2.75, z, 2.56, 1.0, 0.35, tint(C.white), 0, 1)),
    boxPart(0, 2.1, 0, 2.76, 0.16, CAR_LEN - 0.7, tint(C.lemon), 0, 1),
  ]);
}

function boatGeometry(): THREE.BufferGeometry {
  const hull = latheGeo([[0.25, -0.5], [0.8, 0], [1, 0.75]], 8).applyMatrix4(matrix(0, 0, 0, 1.6, 1.5, 4.6));
  const sail = (pts: number[], color: string) => {
    const g = fromArrays([...pts, ...pts], [0, 1, 2, 3, 5, 4]);
    // (Lit from above on both faces: the sun is behind the bay, and grey sails would vanish against the water.)
    const n = g.getAttribute('normal');
    for (let i = 0; i < n.count; i++) n.setXYZ(i, 0, 1, 0);
    return paint(g, () => tint(color));
  };
  return merge([
    paint(hull, (p) => tint(p.y > 0.6 ? C.white : C.navy)),
    boxPart(0, 1, 0, 2.2, 0.25, 6.6, tint(C.wood)),
    boxPart(0, 6, 0.6, 0.16, 10.5, 0.16, tint(C.white)),
    sail([0.1, 1.9, 0.4, 0.1, 10.8, 0.5, 0.9, 1.9, -4.2], '#ffffff'),
    sail([0.1, 1.7, 0.9, 0.1, 9.3, 0.8, 0.7, 1.6, 4.4], '#ffffff'),
  ]);
}

function blimpGeometry(): THREE.BufferGeometry {
  const body = new THREE.SphereGeometry(1, 16, 10).deleteAttribute('uv').rotateZ(Math.PI / 2).scale(6.2, 6.2, 15);
  const fin = (ry: number) => boxPart(0, 4.4, -12.4, 0.5, 5, 5, tint(C.coral), 0, 1).applyMatrix4(new THREE.Matrix4().makeRotationZ(ry));
  return merge([
    paint(body, (p) => tint(Math.abs(p.y) < 1.7 ? C.coral : Math.floor(Math.atan2(p.y, p.x) * 2.55 + 20) % 2 ? '#fff3dc' : '#ffd766')),
    boxPart(0, -6.7, 1, 2, 1.7, 5.4, tint(C.navy)),
    ...[0, 1, 2, 3].map((k) => fin((k * Math.PI) / 2)),
  ]);
}

export interface OutsideOptions {
  track: Track;
  mats: KitMaterials;
  /** Animated water, and the paving under the plaza. */
  water: THREE.Material;
  /** Bright falling water. */
  stream: THREE.Material;
  paving: THREE.Material;
  /** The detailed palm without its planter, for the trees close to the road. */
  palm: { geo: THREE.BufferGeometry; mat: THREE.Material };
  /** Height of the mall's roof (m). */
  roofY: number;
}

export class MallOutside {
  readonly group = new THREE.Group();
  private readonly people: Shoppers;
  private readonly trains: THREE.InstancedMesh;
  private readonly boats: THREE.InstancedMesh;
  private readonly blimp: THREE.Mesh;
  private readonly fleet: { x: number; z: number; ax: number; az: number; w: number; phase: number }[] = [];
  private readonly lineLength = LINE.getLength();
  private readonly m = new THREE.Matrix4();
  private readonly p = new THREE.Vector3();
  private readonly q = new THREE.Vector3();

  constructor(o: OutsideOptions) {
    this.group.name = 'mall-outside';
    const { track, mats, roofY } = o;
    const blocks = roadGuard(track);
    const rnd = rand(41);
    const path = hillPath();
    // From inside the mall the hills, the hotels and the ridges still show over the walls and through the doors; the
    // small things on the ground do not, so they are drawn only for cameras outside or close to a door.
    const far = new Kit();
    const near = new Kit();
    const ground = new ViewZone((x, _y, z) => x < 78 || (z > -60 && x < 190) || (x < 135 && z < -80 && z > -215));
    const palms: [THREE.Matrix4, THREE.Color?][] = [];
    const palm = (x: number, y: number, z: number, s = 1) => palms.push([matrix(x, y, z, s, s * (0.9 + rnd() * 0.3), s, rnd() * 6.3)]);
    const strolls: Stroll[] = [];
    const walk = (a: [number, number, number], b: [number, number, number], n: number) => {
      for (let k = 0; k < n; k++) {
        const off = (rnd() - 0.5) * 3;
        const dx = b[2] - a[2];
        const dz = b[0] - a[0];
        const l = Math.hypot(dx, dz);
        const shift = (p: [number, number, number]): [number, number, number] => [p[0] + (dx / l) * off, p[1], p[2] - (dz / l) * off];
        strolls.push({ a: shift(a), b: shift(b), speed: 0.9 + rnd() * 0.7, phase: rnd() });
      }
    };

    // ---- Land: terraces and hills, ridges, the plaza's paving, the bay ----------------------------------------------
    far.add(hillGeometry(path), null);
    far.add(ridgeGeometry(), null);
    const flat = (x0: number, x1: number, z0: number, z1: number, y: number, tile: number) => {
      const g = new THREE.PlaneGeometry(x1 - x0, z1 - z0).rotateX(-Math.PI / 2).translate((x0 + x1) / 2, y, (z0 + z1) / 2);
      const uv = g.getAttribute('uv') as THREE.BufferAttribute;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * ((x1 - x0) / tile), uv.getY(i) * ((z1 - z0) / tile));
      return g;
    };
    const paving = new THREE.Mesh(merge([
      flat(CORE.x0 - 1, 150.5, CORE.z0 - 1, QUAY, -0.05, 12),
      flat(150, EAST_QUAY.x1, 47, EAST_QUAY.z1, -0.05, 12),
    ]), o.paving);
    paving.receiveShadow = true;
    const bay = new THREE.Mesh(flat(-760, 900, QUAY - 14, 760, SEA, 26), o.water);
    bay.name = 'bay';
    this.group.add(paving, bay);
    for (const [x, z, r, h, seed] of [[-60, 420, 70, 34, 1], [90, 520, 95, 48, 2.2], [250, 400, 60, 26, 3.1], [-235, 470, 80, 40, 4.4]] as const) far.add(island(x, z, r, h, seed), null);

    // The headland west of the bay with its lighthouse: straight ahead of the ramp's last bend.
    const cape = { x: -262, z: 128 };
    far.add(island(cape.x, cape.z, 58, 15, 0.7, 22), null);
    for (let k = 0; k < 5; k++) far.cyl(cape.x, 14 + k * 5.4, cape.z, 4 - k * 0.42, 3.58 - k * 0.42, 5.4, k % 2 ? C.white : C.coral, 12);
    far.cyl(cape.x, 41, cape.z, 3.2, 3.2, 0.6, C.navy, 12);
    far.cyl(cape.x, 41.6, cape.z, 1.5, 1.5, 2.8, '#ffe9a8', 8, 1.7);
    far.cyl(cape.x, 44.4, cape.z, 2.3, 0.1, 2, C.coral, 10);
    for (let k = 0; k < 7; k++) palm(cape.x + Math.cos(k * 0.9 + 0.4) * (22 + (k % 3) * 9), 9.5 - (k % 3) * 2, cape.z + Math.sin(k * 0.9 + 0.4) * (22 + (k % 3) * 9), 1.3);

    // ---- The hillside: palms on the terraces, a pastel town above them, towers on the shoulder ----------------------------
    const pastel = ['#ffe3bd', '#ffc9a3', '#f7b7a3', '#fff1d6', '#bfe3da', '#ffdf8f', '#e9c6d8'];
    const cascadeAt = 0.5; // (share of the path: the corner that faces the deck's last straight)
    for (let k = 0; k < 74; k++) {
      const u = rnd();
      const d = [12, 27, 43, 61, 82, 112, 150][k % 7] + (rnd() - 0.5) * 5;
      if (Math.abs(u - cascadeAt) < 0.03) continue;
      const s = onHill(path, u, d);
      if (s.y > 0.5) palm(s.x, s.y - 0.3, s.z, 0.95 + rnd() * 0.5);
    }
    for (let k = 0; k < 40; k++) {
      const u = (k + 0.5) / 40;
      if (Math.abs(u - cascadeAt) < 0.05) continue;
      const row = k % 3;
      const d = [59, 86, 116][row] + rnd() * 6;
      const s = onHill(path, u, d);
      const h = [6, 9, 12][row] + rnd() * 5;
      if (s.y < 8 || s.z > 0) continue;
      house(near, rnd, s.x, s.y, s.z, 10 + rnd() * 6, h, 9 + rnd() * 3, pastel[Math.floor(rnd() * pastel.length)], s.ry + (rnd() - 0.5) * 0.3);
    }
    // Hedges in bloom along the first terraces' edges: thin bands of colour that show how the steps climb.
    for (const [k, [at, h]] of STEPS.slice(0, 4).entries()) {
      for (let i = 0; i + 1 < path.length; i++) {
        const [p, q] = [path[i], path[i + 1]];
        if (p.z > -25 || (i + k) % 4 === 3) continue;
        const d = at + 1.6;
        near.beam(V(p.x + p.nx * d, hillAt(d, p.x, p.z) + 0.4, p.z + p.nz * d), V(q.x + q.nx * d, hillAt(d, q.x, q.z) + 0.4, q.z + q.nz * d), 1.2, 1, [C.pink, C.leaf, C.coral, C.leaf][(i + k + Math.round(h)) % 4]);
      }
    }
    // Towers on the shoulder of the hill, tall enough to show from the plaza and the ramp.
    for (const [u, d, w, h, color, round] of [[0.12, 128, 24, 46, '#ffe7c4', 0], [0.26, 142, 20, 62, '#bfe3da', 14], [0.38, 120, 26, 34, '#ffc9a3', 0], [0.63, 128, 22, 54, '#fff1d6', 0], [0.74, 140, 19, 40, '#ffd1b8', 14]] as const) {
      const s = onHill(path, u, d);
      far.storeys(s.x, s.y - 8, s.z, w, h + 8, w * 0.7, color, s.ry, round);
      if (round) {
        far.cyl(s.x, s.y + h, s.z, w / 2 + 1, w / 2 + 1, 1, C.white, round);
        far.cyl(s.x, s.y + h + 1, s.z, w * 0.3, 0.2, 8, C.teal, round);
      } else {
        far.box(s.x, s.y + h, s.z, w + 1.4, 1, w * 0.7 + 1.4, C.white, s.ry);
        far.storeys(s.x, s.y + h + 1, s.z, w * 0.55, 7, w * 0.4, C.cream, s.ry);
        far.box(s.x, s.y + h + 8, s.z, w * 0.55 + 1, 0.8, w * 0.4 + 1, C.coral, s.ry);
      }
    }

    // The cascade: a stream that drops down all five terraces into a pool, dead ahead at the end of the deck.
    const falls: number[] = [];
    {
      const p = path[Math.round(cascadeAt * (path.length - 1))];
      const [tx, tz] = [-p.nz, p.nx];
      const strip = (d0: number, y0: number, d1: number, y1: number, half: number) => {
        const corner = (d: number, y: number, s: number) => [p.x + p.nx * d + tx * half * s, y, p.z + p.nz * d + tz * half * s];
        falls.push(...corner(d0, y0, -1), ...corner(d0, y0, 1), ...corner(d1, y1, -1), ...corner(d1, y1, -1), ...corner(d0, y0, 1), ...corner(d1, y1, 1));
      };
      let y = 0.25;
      let d = -7;
      for (const [at, h] of STEPS) {
        strip(d, y, at - 0.9, y, 6.5);
        strip(at - 0.9, y, at - 0.5, h + 0.3, 5.5);
        y = h + 0.3;
        d = at - 0.5;
        for (const s of [-1, 1]) near.box(p.x + p.nx * (at + 0.5) + tx * 7.6 * s, h - 3.6, p.z + p.nz * (at + 0.5) + tz * 7.6 * s, 2.4, 5.4, 2.4, C.cream, Math.atan2(p.nx, p.nz));
      }
      strip(d, y, d + 26, y + 0.5, 5);
      for (const [d0, half] of [[-7.5, 8]] as const) near.box(p.x + p.nx * d0, -0.1, p.z + p.nz * d0, half * 2, 0.9, 1, C.cream, Math.atan2(p.nx, p.nz));
    }

    // ---- The plaza's garden between the start straight and the deck: three planted tiers under the golden palm ----------------
    const G = GARDEN;
    const tiers: [number, number, number, number][] = [[150, 62, 0, 2.4], [112, 44, 2.4, 2.6], [70, 28, 5, 2.8]];
    tiers.forEach(([w, d, y, h], k) => {
      near.box(G.x, y - 0.2, G.z, w, h, d, ['#efd9b2', '#e6c08f', '#efd9b2'][k]);
      near.box(G.x, y + h - 0.2, G.z, w - 1.6, 0.22, d - 1.6, k % 2 ? '#8cc95a' : '#6fb84f');
      // Flower ribbons just behind each wall, broken where the water steps come down.
      for (const sx of [-1, 1]) {
        for (let i = 0; i < 3; i++) {
          const len = (w / 2 - 9) / 3;
          near.box(G.x + sx * (8 + len * (i + 0.5)), y + h, G.z + d / 2 - 2, len - 1.4, 0.7, 1.5, [C.coral, C.lemon, C.pink][(i + k) % 3]);
          near.box(G.x + sx * (8 + len * (i + 0.5)), y + h, G.z - d / 2 + 2, len - 1.4, 0.7, 1.5, [C.pink, C.coral, C.lemon][(i + k) % 3]);
        }
      }
    });
    goldenPalm(near, G.x, 7.6, G.z - 3);
    for (const [dx, dz, y] of [[-66, 24, 2.2], [66, 24, 2.2], [-66, -24, 2.2], [66, -24, 2.2], [-48, 16, 4.8], [48, 16, 4.8], [-48, -15, 4.8], [48, -15, 4.8], [-28, 6, 7.6], [28, 6, 7.6], [-22, -8, 7.6], [22, -8, 7.6], [-30, 25, 2.2], [30, 25, 2.2]]) palm(G.x + dx, y, G.z + dz, 1.15);
    {
      // Water steps down the middle of the south face, into a pool that faces the grid.
      const w = 5;
      const put = (z0: number, y0: number, z1: number, y1: number) => falls.push(G.x - w, y0, z0, G.x - w, y1, z1, G.x + w, y0, z0, G.x + w, y0, z0, G.x - w, y1, z1, G.x + w, y1, z1);
      const faces = tiers.map(([, d, y, h]) => ({ z: G.z + d / 2 + 0.25, lo: y, hi: y + h + 0.15 })).reverse();
      let z = G.z + 6;
      for (const f of faces) {
        put(z, f.hi, f.z, f.hi);
        put(f.z, f.hi, f.z + 0.5, f.lo + 0.15);
        z = f.z + 0.5;
      }
      put(z, 0.3, z + 11, 0.3);
      near.box(G.x, -0.1, z + 11.4, 2 * w + 2, 0.8, 1, C.cream);
      for (const s of [-1, 1]) near.box(G.x + s * (w + 0.5), -0.1, z + 5.6, 1, 0.8, 12, C.cream);
    }
    const water = fromArrays(falls, [...Array(falls.length / 3).keys()]);
    const uv = new Float32Array((falls.length / 3) * 2);
    for (let i = 0; i < uv.length / 2; i++) {
      uv[2 * i] = (falls[3 * i] + falls[3 * i + 2]) / 9;
      uv[2 * i + 1] = falls[3 * i + 1] / 5 + (falls[3 * i + 2] - falls[3 * i]) / 14;
    }
    water.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    const streams = new THREE.Mesh(water, o.stream);
    streams.name = 'streams';
    this.group.add(streams);

    // ---- Planting on the plaza itself: beds and lawns that break up the paving on both sides of the road ---------------------------------
    // Round beds, most with a palm, in loose rows that follow the road; a second fountain court inside the ramp's bend.
    const accents = [C.coral, C.teal, C.lemon, C.pink];
    const plaza: [number, number, number][] = [
      [-84, 33, 4.5], [-54, 31, 4], [-28, 28, 5], [2, 27, 4], [34, 29, 5], [84, 32, 4.5], [112, 30, 5], [134, 36, 4],
      [-98, -25, 4.5], [-72, -23, 4], [-46, -25, 4.5], [-6, -25, 4.5], [20, -24, 4], [62, -24, 5], [84, -40, 5], [112, -38, 6], [134, -48, 5], [100, -62, 5], [74, -66, 4.5],
      [-178, -98, 4.5], [-179, -72, 4], [-178, -46, 4.5], [-176, -20, 5], [-168, 8, 5], [-150, 28, 5], [-120, 30, 5], [-172, 34, 4.5],
      [-138, -96, 4.5], [-136, -56, 4.5], [-122, -30, 4.5],
    ];
    plaza.forEach(([x, z, r], k) => {
      if (blocks(x, z, r, 0, 2, 3)) return;
      // A lawn round every bed, flush with the paving, so it reads as a garden and not as a row of pots.
      near.add(new THREE.CircleGeometry(r + 3.2, 20).rotateX(-Math.PI / 2).scale(1.5, 1, 1).translate(x, 0, z), k % 2 ? '#8cc95a' : '#79ba50');
      flowerBed(near, x, 0, z, r, accents[k % 4]);
      if (!blocks(x, z, 5.5, 0, 12)) palm(x, 0.6, z, 1.15 + (k % 3) * 0.2);
    });

    // ---- The boardwalk along the bay: planks, a railing, lamps, stalls, parasols, the pier --------------------------------------
    for (let k = 0; k < 6; k++) near.box(-20, -0.02, 50 + k * 2, 338, 0.06 + (k % 2) * 0.01, 1.92, k % 2 ? '#cf9f69' : '#bd8a55');
    near.box(-20, -3, QUAY, 340, 3.3, 1, C.cream);
    near.box(EAST_QUAY.x0 + 175, -3, EAST_QUAY.z1, 350, 3.3, 1, C.cream);
    near.box(EAST_QUAY.x0, -3, (QUAY + EAST_QUAY.z1) / 2, 1, 3.3, EAST_QUAY.z1 - QUAY, C.cream);
    for (const y of [0.75, 1.25]) near.box(-20, y, QUAY - 0.6, 336, 0.09, 0.09, C.white);
    for (let x = -186; x <= 146; x += 8.3) near.box(x, 0.2, QUAY - 0.6, 0.2, 1.15, 0.2, C.white);
    for (let x = -176; x <= 146; x += 26) {
      near.cyl(x, 0, 49.4, 0.16, 0.1, 5, C.teal, 5);
      near.add(new THREE.SphereGeometry(0.5, 7, 5).translate(x, 5.3, 49.4), '#fff0c4', undefined, 1.6);
      palm(x + 13, 0, 47.6, 1.2);
    }
    [-96, -66, -8, 20, 74, 106].forEach((x, k) => kiosk(near, x, 0, 39.5 + (k % 2) * 2, accents[k % 4]));
    for (let k = 0; k < 13; k++) {
      const x = -86 + k * 16.5;
      if (!blocks(x, 36, 2, 0, 3, 8)) parasol(near, x, 0, 35.5 + (k % 3) * 3.4, accents[(k + 1) % 4]);
    }
    const pier = 104;
    near.box(pier, 0.02, 108, 7, 0.3, 94, '#c4925c');
    for (let z = 66; z < 150; z += 14) for (const s of [-1, 1]) near.cyl(pier + s * 2.8, -4, z, 0.35, 0.35, 5.2, C.wood, 5);
    near.cyl(pier, -0.6, 160, 14, 14, 0.9, '#c4925c', 16);
    for (let k = 0; k < 8; k++) near.cyl(pier + Math.cos((k / 8) * 6.283) * 10.5, 0.3, 160 + Math.sin((k / 8) * 6.283) * 10.5, 0.4, 0.4, 6.4, C.white, 6);
    near.lathe(pier, 160, [[12.6, 6.6], [12.6, 7.3], [9, 10.2], [3.4, 12.4], [3.2, 14], [0, 17.5]], 16, C.teal);
    near.lathe(pier, 160, [[12.8, 6.5], [12.9, 6.9]], 16, '#ffd98a', 1.5);
    walk([-180, 0.05, 55], [-20, 0.05, 55], 9);
    walk([-30, 0.05, 56], [146, 0.05, 56], 10);
    walk([pier, 0.35, 66], [pier, 0.35, 150], 4);
    walk([-105, 0, 44], [120, 0, 44.5], 8);
    walk([G.x - 80, 0, G.z + 35.5], [G.x - 12, 0, G.z + 35.5], 4);
    walk([G.x + 12, 0, G.z + 35.5], [G.x + 78, 0, G.z + 35.5], 5);
    walk([G.x - 52, 2.6, G.z + 25.5], [G.x - 12, 2.6, G.z + 25.5], 3);
    walk([G.x + 12, 2.6, G.z + 25.5], [G.x + 52, 2.6, G.z + 25.5], 3);

    // ---- The hotels on the east quay: right of the doors as you leave the grid, and over the wall from inside ---------------------------
    const hotel = (x: number, z: number, w: number, d: number, color: string, tiersH: number[], ry = 0) => {
      let y = 0;
      tiersH.forEach((h, k) => {
        const s = 1 - k * 0.22;
        far.storeys(x, y, z, w * s, h, d * s, color, ry);
        y += h;
        far.box(x, y, z, w * s + 2, 0.9, d * s + 2, k === tiersH.length - 1 ? C.coral : C.white, ry);
        if (k < tiersH.length - 1) far.box(x, y + 0.9, z, w * s + 0.6, 0.9, d * s + 0.6, C.leaf, ry); // a planted ledge
        y += 0.9;
      });
      return y;
    };
    hotel(188, 92, 34, 20, '#ffd9b0', [24, 15, 10], 0.12);
    far.storeys(246, 0, 94, 27, 66, 27, '#fff1d6', 0, 18);
    for (const [y, r] of [[22, 15], [44, 15], [66, 15.6]]) far.cyl(246, y, 94, r, r, 1.1, C.teal, 18);
    far.lathe(246, 94, [[11, 67], [11, 70], [7.5, 75], [0, 78]], 18, C.coral);
    far.lathe(246, 94, [[11.4, 68], [11.4, 69]], 18, '#ffd98a', 1.6);
    hotel(318, 96, 44, 22, '#bfe3da', [34, 14], -0.08);
    hotel(394, 92, 26, 20, '#ffc9b4', [50, 12]);
    for (let k = 0; k < 9; k++) palm(158 + k * 32, 0, 66 + (k % 2) * 44, 1.4);

    // ---- On the mall itself: the sunrise fan over the doors, sails and palms along the roof's edge -------------------------------------
    {
      const [x, y, z] = [149.4, roofY + 2, 0];
      const RAYS = 11;
      for (let k = 0; k < RAYS; k++) {
        const [a, b] = [k + 0.06, k + 0.94].map((v) => (v / RAYS) * Math.PI);
        const r = k % 2 ? 19 : 15.5;
        const pos: number[] = [];
        for (const px of [x - 0.5, x + 0.5]) for (const [ang, rad] of [[a, 6.6], [b, 6.6], [a, r], [b, r]]) pos.push(px, y + Math.sin(ang) * rad, z + Math.cos(ang) * rad);
        // Front (towards the grid), back, rim and the two flanks.
        far.add(fromArrays(pos, [0, 2, 1, 1, 2, 3, 4, 5, 6, 5, 7, 6, 2, 6, 3, 3, 6, 7, 0, 4, 2, 2, 4, 6, 1, 3, 5, 5, 3, 7]), k % 2 ? C.lemon : C.coral, undefined, k % 2 ? 1.02 : 0.95);
      }
      far.add(new THREE.CylinderGeometry(5.8, 5.8, 1.6, 20, 1, false, 0, Math.PI).rotateZ(Math.PI / 2).translate(x, y, z), '#ffc13b', undefined, 1.15);
      far.box(x, y - 0.5, z, 2, 1, 41, C.white);
    }
    for (const [x, z, r, h, color] of [[98, -96, 13, 11, C.white], [121, -100, 11, 9, C.coral], [139, -94, 9, 8, C.lemon], [92, -124, 10, 9, C.white]] as const) {
      far.cyl(x, roofY, z, 0.3, 0.3, h + 3, C.white, 5);
      far.tent(x, roofY + 3.4, z, r, h, color, color === C.white ? '#ffe9c9' : C.white, 10);
    }
    for (const [x, z] of [[151, -34], [151, -48], [151, -64], [151, 30], [151, 42], [80, -90], [80, -106], [80, -196], [80, -212], [80, -230], [164, 46], [186, 46], [208, 46]]) palm(x, roofY + 1.2, z, 0.85);

    monorail(near, blocks);

    // ---- Things that move ----------------------------------------------------------------------------------------------------------------
    this.trains = new THREE.InstancedMesh(trainCarGeometry(), mats.solid, 2 * TRAIN_CARS);
    this.trains.frustumCulled = false;
    this.boats = new THREE.InstancedMesh(boatGeometry(), mats.solid, 11);
    this.boats.frustumCulled = false;
    for (let k = 0; k < 11; k++) {
      // West of the pier they come close to the boardwalk; east of it they keep outside the pier's head and the wide quay.
      const x = -128 + k * 34;
      this.fleet.push({ x, z: (x < 40 ? 106 : 206) + ((k * 53) % 90), ax: 20 + rnd() * 18, az: 8 + rnd() * 10, w: (k % 2 ? 1 : -1) * (0.03 + rnd() * 0.02), phase: rnd() * 6.3 });
      this.boats.setColorAt(k, tint(['#ffffff', '#ffd0c4', '#fff0b8', '#c9f2ec'][k % 4]));
    }
    this.blimp = new THREE.Mesh(blimpGeometry(), mats.solid);
    this.people = new Shoppers(strolls, mats.solid);
    // Trees on the plaza get the detailed model up close; those on the hills and the roof never come near.
    const onPlaza = ([m]: [THREE.Matrix4, THREE.Color?]) => m.elements[13] < 9 && m.elements[12] > CORE.x0 - 16 && m.elements[12] < 152 && m.elements[14] > -112;
    const farPalm = farPalmGeometry();
    ground.put(near.build(mats, 'near'), this.people.mesh, this.trains, this.boats);
    this.group.add(far.build(mats, 'far'), ground, this.blimp, ...instanceCells(o.palm.geo, farPalm, o.palm.mat, palms.filter(onPlaza), { cell: 140, swap: 45, reach: 330 }),
      ...instanceCells(farPalm, null, o.palm.mat, palms.filter((p) => !onPlaza(p)), { cell: 420, swap: 0, reach: 330 }));
    this.update(0);
  }

  update(time: number): void {
    this.people.update(time);
    // Two trains, half a lap apart, at 13 m/s. Each car takes its heading from the line just ahead of and behind it.
    for (let k = 0; k < 2 * TRAIN_CARS; k++) {
      const s = time * 13 + (k < TRAIN_CARS ? 0 : this.lineLength / 2) + (k % TRAIN_CARS) * CAR_LEN;
      const u = (v: number) => (((v / this.lineLength) % 1) + 1) % 1;
      LINE.getPointAt(u(s - 2.6), this.p);
      LINE.getPointAt(u(s + 2.6), this.q);
      const dx = this.q.x - this.p.x;
      const dz = this.q.z - this.p.z;
      const mid = this.p.lerp(this.q, 0.5);
      this.m.copy(matrix(mid.x, mid.y - 0.75, mid.z, 1, 1, 1, Math.atan2(dx, dz), -Math.atan2((this.q.y - mid.y) * 2, Math.hypot(dx, dz))));
      this.trains.setMatrixAt(k, this.m);
    }
    this.trains.instanceMatrix.needsUpdate = true;
    this.fleet.forEach((b, k) => {
      const a = b.phase + time * b.w;
      const heading = Math.atan2(-Math.sin(a) * b.ax * Math.sign(b.w), Math.cos(a) * b.az * Math.sign(b.w));
      this.boats.setMatrixAt(k, matrix(b.x + Math.cos(a) * b.ax, SEA + 0.1 + 0.18 * Math.sin(time * 1.1 + k), b.z + Math.sin(a) * b.az, 1.15, 1.15, 1.15, heading, 0.03 * Math.sin(time * 0.9 + k), 0.09 + 0.05 * Math.sin(time * 0.7 + k * 2)));
    });
    this.boats.instanceMatrix.needsUpdate = true;
    // The blimp drifts round the plaza, high above everything.
    const a = time * 0.028 - 0.5;
    this.blimp.position.set(20 + Math.cos(a) * 170, 74 + 2 * Math.sin(time * 0.3), -30 + Math.sin(a) * 140);
    this.blimp.rotation.y = Math.atan2(-Math.sin(a) * 170, Math.cos(a) * 140);
  }
}
