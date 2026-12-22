/**
 * Shared building blocks for Palm Plaza's surroundings (mallOutside.ts, mallAtrium.ts):
 *
 *   - `Kit` collects coloured shapes and bakes them into at most four meshes (painted, glowing, windowed, glass), so a
 *     whole landscape costs a handful of draw calls.
 *   - `ViewZone` hides a group for the cameras that cannot see it (the bay from deep inside the mall, say). It decides per
 *     camera, so every split-screen view gets its own answer.
 *   - `InstanceCells` splits a big set of instances into map cells with a cheap far model.
 *   - `roadGuard` answers "would this block a road?", for everything that is placed by rule rather than by hand.
 *
 * No canvas is touched here: the geometry can be built (and checked triangle by triangle) in the tests.
 */
import * as THREE from 'three';
import { allRoadSamples } from '../../track/mallPlan';
import type { Track, TrackSample } from '../../sim/track';
import { envQuality } from './batch';
import { fromArrays, matrix, merge, paint } from './geo';
import { boxPart } from './parts';

/** The surroundings' palette: warm stone, sea teal, coral and lemon accents (the same accents as the wayfinding). */
export const C = {
  cream: '#fff3dc', sand: '#e9cfa2', stone: '#d9c3a0', terracotta: '#d98a5f', coral: '#ff6f5c', lemon: '#ffcf4a',
  teal: '#17a99b', aqua: '#7fe0dc', navy: '#1c2a4a', leaf: '#3c9a48', grass: '#79bb52', wood: '#b9814f', white: '#fffaf0', pink: '#ff9db5',
};

/** Headroom (m) above a road that all scenery leaves free: a kart in a jump plus its chase camera, with room to spare. */
export const HEADROOM = 9;

/** Keep only what the kit's materials read, so all parts merge (and no unused attribute reaches the GPU). */
function strip(g: THREE.BufferGeometry, keep: string[]): THREE.BufferGeometry {
  for (const name of Object.keys(g.attributes)) if (!keep.includes(name)) g.deleteAttribute(name);
  return g;
}

const _col = new THREE.Color();
export const tint = (hex: string, k = 1): THREE.Color => new THREE.Color(hex).multiplyScalar(k);

export interface KitMaterials {
  solid: THREE.Material;
  glow: THREE.Material;
  windows: THREE.Material;
  glass: THREE.Material;
}

export class Kit {
  private readonly solid: THREE.BufferGeometry[] = [];
  private readonly glowing: THREE.BufferGeometry[] = [];
  private readonly windowed: THREE.BufferGeometry[] = [];
  private readonly glassy: THREE.BufferGeometry[] = [];

  /** Any geometry in one colour (or already painted when `color` is null). */
  add(g: THREE.BufferGeometry, color: string | null, m?: THREE.Matrix4, glow = 0): void {
    if (color) {
      const c = tint(color, glow || 1);
      paint(g, () => c);
    }
    if (m) g.applyMatrix4(m);
    if (!g.index) g.setIndex([...Array(g.getAttribute('position').count).keys()]); // (all parts of a mesh must be indexed alike)
    (glow ? this.glowing : this.solid).push(strip(g, ['position', 'normal', 'color']));
  }
  /** Box centred on (x, z), standing on y. */
  box(x: number, y: number, z: number, w: number, h: number, d: number, color: string, ry = 0, glow = 0): void {
    this.add(boxPart(x, y + h / 2, z, w, h, d, tint(color, glow || 1), ry, glow ? 1 : 0.82), null, undefined, glow);
  }
  /** Cylinder or cone standing on y. */
  cyl(x: number, y: number, z: number, r0: number, r1: number, h: number, color: string, seg = 10, glow = 0): void {
    this.add(new THREE.CylinderGeometry(r1, r0, h, seg, 1).translate(x, y + h / 2, z), color, undefined, glow);
  }
  /** A cone of alternating coloured wedges (parasols, tents, kiosk roofs), rim at y. */
  tent(x: number, y: number, z: number, r: number, h: number, a: string, b: string, seg = 8): void {
    const pos: number[] = [];
    const col: number[] = [];
    for (let i = 0; i < seg; i++) {
      const [p, q] = [i, i + 1].map((k) => (k / seg) * Math.PI * 2);
      pos.push(x + Math.cos(q) * r, y, z + Math.sin(q) * r, x + Math.cos(p) * r, y, z + Math.sin(p) * r, x, y + h, z);
      _col.set(i % 2 ? a : b);
      for (let k = 0; k < 3; k++) col.push(_col.r * (k === 2 ? 1 : 0.86), _col.g * (k === 2 ? 1 : 0.86), _col.b * (k === 2 ? 1 : 0.86));
    }
    const g = fromArrays(pos, pos.map((_, i) => i).slice(0, seg * 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    this.solid.push(g);
  }
  /** A straight beam between two points. */
  beam(a: THREE.Vector3, b: THREE.Vector3, w: number, h: number, color: string, glow = 0): void {
    const d = b.clone().sub(a);
    const g = boxPart(0, 0, 0, w, h, d.length(), tint(color, glow || 1), 0, glow ? 1 : 0.8);
    g.applyMatrix4(new THREE.Matrix4().lookAt(b, a, new THREE.Vector3(0, 1, 0)).setPosition(a.clone().lerp(b, 0.5)));
    this.add(g, null, undefined, glow);
  }
  /**
   * The storeys of a building: four walls (or a drum with `round`) whose windows come from a repeating texture, one window
   * per ~4 x 3.5 m. The caller adds the roof.
   */
  storeys(x: number, y: number, z: number, w: number, h: number, d: number, color: string, ry = 0, round = 0): void {
    const c = tint(color);
    const wrap = (g: THREE.BufferGeometry, width: number) => {
      const uv = g.getAttribute('uv') as THREE.BufferAttribute;
      const cols = Math.max(1, Math.round(width / 4)) / 4;
      const rows = Math.max(1, Math.round(h / 3.5)) / 4;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * cols, uv.getY(i) * rows);
      paint(g, () => c);
      this.windowed.push(strip(g, ['position', 'normal', 'color', 'uv']));
    };
    if (round) {
      wrap(new THREE.CylinderGeometry(w / 2, w / 2, h, round, 1, true).applyMatrix4(matrix(x, y + h / 2, z, 1, 1, 1, ry)), Math.PI * w);
      return;
    }
    const frame = matrix(x, y + h / 2, z, 1, 1, 1, ry);
    for (let k = 0; k < 4; k++) {
      const [width, off] = k % 2 ? [d, w / 2] : [w, d / 2];
      wrap(new THREE.PlaneGeometry(width, h).translate(0, 0, off).rotateY((k * Math.PI) / 2).applyMatrix4(frame), width);
    }
  }
  /** See-through panes (railings, lift shafts, domes). */
  pane(g: THREE.BufferGeometry): void {
    if (!g.index) g.setIndex([...Array(g.getAttribute('position').count).keys()]);
    this.glassy.push(strip(g, ['position', 'normal']));
  }
  /** Stand-in for a surface of revolution round (x, z): [radius, height] pairs. */
  lathe(x: number, z: number, profile: [number, number][], seg: number, color: string, glow = 0): void {
    const pos: number[] = [];
    const idx: number[] = [];
    // Every band has its own vertices: crisp edges between a floor and its fascia.
    for (let i = 0; i + 1 < profile.length; i++) {
      const base = pos.length / 3;
      for (let j = 0; j <= seg; j++) {
        const a = (j / seg) * Math.PI * 2;
        for (const [r, y] of [profile[i], profile[i + 1]]) pos.push(x + Math.cos(a) * r, y, z + Math.sin(a) * r);
      }
      for (let j = 0; j < seg; j++) {
        const k = base + j * 2;
        idx.push(k, k + 1, k + 2, k + 2, k + 1, k + 3);
      }
    }
    this.add(fromArrays(pos, idx), color, undefined, glow);
  }

  build(mats: KitMaterials, name: string): THREE.Group {
    const group = new THREE.Group();
    group.name = name;
    for (const [parts, mat] of [[this.solid, mats.solid], [this.glowing, mats.glow], [this.windowed, mats.windows], [this.glassy, mats.glass]] as const) {
      if (!parts.length) continue;
      const mesh = new THREE.Mesh(merge(parts), mat);
      mesh.receiveShadow = mat === mats.solid;
      group.add(mesh);
    }
    return group;
  }
}

/** Shows its content only to the cameras for which `sees(x, y, z)` holds. (An LOD, because three.js updates those per camera.) */
export class ViewZone extends THREE.LOD {
  private readonly content = new THREE.Group();
  constructor(private readonly sees: (x: number, y: number, z: number) => boolean) {
    super();
    super.add(this.content);
  }
  put(...objects: THREE.Object3D[]): this {
    this.content.add(...objects);
    return this;
  }
  override update(camera: THREE.Camera): void {
    const e = camera.matrixWorld.elements;
    this.content.visible = this.sees(e[12], e[13], e[14]);
  }
}

/**
 * Can a camera at (x, z) see the depths of the mall (the garden, the spiral, the tower)? Only from inside, or on the deck
 * looking back through the exit: from the plaza the doors show nothing but the upper floor, straight ahead.
 */
export const seesDeepInside = (x: number, _y: number, z: number): boolean => (x > 78 && (z < -78 || x > 115)) || (x > 10 && z < -100 && z > -200);

/** One map cell of `instanceCells`: the detailed model close by, the cheap one further off, nothing beyond `reach`. */
class InstanceCell extends THREE.LOD {
  private readonly centre = new THREE.Vector3();
  private readonly radius: number;
  constructor(private readonly near: THREE.InstancedMesh, private readonly distant: THREE.InstancedMesh | null, private readonly swap: number, private readonly reach: number) {
    super();
    near.computeBoundingSphere();
    this.centre.copy(near.boundingSphere!.center);
    this.radius = near.boundingSphere!.radius;
    this.add(near);
    if (distant) this.add(distant);
  }
  override update(camera: THREE.Camera): void {
    const e = camera.matrixWorld.elements;
    const d = Math.hypot(e[12] - this.centre.x, e[13] - this.centre.y, e[14] - this.centre.z) - this.radius;
    const close = d < this.swap * envQuality.lod;
    this.near.visible = this.distant ? close : d < this.reach;
    if (this.distant) this.distant.visible = !close && d < this.reach;
  }
}

/** Split instances into `cell`-metre map squares, each culled and simplified on its own. */
export function instanceCells(near: THREE.BufferGeometry, far: THREE.BufferGeometry | null, mat: THREE.Material, list: [THREE.Matrix4, THREE.Color?][], o: { cell: number; swap: number; reach: number; shadow?: boolean }): THREE.Object3D[] {
  const cells = new Map<string, [THREE.Matrix4, THREE.Color?][]>();
  for (const it of list) {
    const key = `${Math.floor(it[0].elements[12] / o.cell)},${Math.floor(it[0].elements[14] / o.cell)}`;
    cells.set(key, [...(cells.get(key) ?? []), it]);
  }
  const make = (geo: THREE.BufferGeometry, items: [THREE.Matrix4, THREE.Color?][], shadow: boolean) => {
    const m = new THREE.InstancedMesh(geo, mat, items.length);
    items.forEach(([mt, c], i) => {
      m.setMatrixAt(i, mt);
      if (c) m.setColorAt(i, c);
    });
    m.castShadow = shadow;
    m.receiveShadow = true;
    return m;
  };
  return [...cells.values()].map((items) => new InstanceCell(make(near, items, !!o.shadow), far && make(far, items, false), o.swap, o.reach));
}

/**
 * Would something at (x, z) with radius r, between the heights y0 and y1, stand in or hang into a road? The guarded space is
 * the road with its verge plus `margin`, from just below the surface up to HEADROOM.
 */
export function roadGuard(track: Track): (x: number, z: number, r: number, y0: number, y1: number, margin?: number) => boolean {
  const CELL = 32;
  const cells = new Map<string, TrackSample[]>();
  for (const q of allRoadSamples(track)) {
    const key = `${Math.floor(q.x / CELL)},${Math.floor(q.z / CELL)}`;
    const list = cells.get(key);
    if (list) list.push(q);
    else cells.set(key, [q]);
  }
  return (x, z, r, y0, y1, margin = 0.6) => {
    const span = Math.ceil((r + 13 + margin) / CELL);
    const cx = Math.floor(x / CELL);
    const cz = Math.floor(z / CELL);
    for (let i = cx - span; i <= cx + span; i++) for (let j = cz - span; j <= cz + span; j++) {
      for (const q of cells.get(`${i},${j}`) ?? []) {
        if (y0 > q.y + HEADROOM || y1 < q.y - 0.3) continue;
        const reach = r + q.width / 2 + track.def.offroadWidth + margin;
        if ((q.x - x) ** 2 + (q.z - z) ** 2 < reach * reach) return true;
      }
    }
    return false;
  };
}

/** A palm for the distance (about 45 triangles): bent trunk, seven folded fronds, a planter if asked. Same size as the planter palms. */
export function farPalmGeometry(planter = false): THREE.BufferGeometry {
  const pos: number[] = [];
  const col: number[] = [];
  const tri = (pts: number[][], color: string, k = 1) => {
    _col.set(color).multiplyScalar(k);
    for (const p of pts) {
      pos.push(...p);
      col.push(_col.r, _col.g, _col.b);
    }
  };
  for (let k = 0; k < 3; k++) {
    const [a, b] = [k, k + 1].map((j) => (j / 3) * Math.PI * 2);
    const at = (ang: number, r: number, x: number, y: number) => [x + Math.cos(ang) * r, y, Math.sin(ang) * r];
    const rings: [number, number, number][] = [[0.36, 0, 0], [0.27, 0.35, 3.8], [0.2, 0.8, 6.5]];
    for (let i = 0; i < 2; i++) {
      const [lo, hi] = [rings[i], rings[i + 1]];
      tri([at(b, lo[0], lo[1], lo[2]), at(a, lo[0], lo[1], lo[2]), at(a, hi[0], hi[1], hi[2])], '#8a6a46');
      tri([at(b, lo[0], lo[1], lo[2]), at(a, hi[0], hi[1], hi[2]), at(b, hi[0], hi[1], hi[2])], '#8a6a46');
    }
  }
  for (let k = 0; planter && k < 6; k++) {
    const [[ax, az], [bx, bz]] = [k, k + 1].map((j) => [Math.cos((j / 6) * Math.PI * 2) * 1.35, Math.sin((j / 6) * Math.PI * 2) * 1.35]);
    tri([[bx, 0, bz], [ax, 0, az], [ax, 0.92, az]], '#f1ede4', 0.9);
    tri([[bx, 0, bz], [ax, 0.92, az], [bx, 0.92, bz]], '#f1ede4', 0.9);
    tri([[bx, 0.92, bz], [ax, 0.92, az], [0, 0.92, 0]], '#7d6a45');
  }
  for (let k = 0; k < 7; k++) {
    const a = (k / 7) * Math.PI * 2;
    const [c, s] = [Math.cos(a), Math.sin(a)];
    const p = (along: number, side: number, y: number) => [0.8 + c * along - s * side, 6.5 + y, s * along + c * side];
    const green = k % 2 ? '#37923f' : '#4db455';
    const lift = k % 2 ? 0.3 : 0.7;
    // Two slopes of a ridge out to the bend, then two down to the tip.
    for (const side of [-1, 1]) {
      const wing = [p(0.2, 0, 0.1), p(2.1, 0, lift), p(1.9, side * 1.05, lift - 0.75)];
      const tip = [p(2.1, 0, lift), p(4, 0, -1.9), p(1.9, side * 1.05, lift - 0.75)];
      tri(side > 0 ? wing : wing.reverse(), green, side > 0 ? 1 : 0.85);
      tri(side > 0 ? tip : tip.reverse(), green, side > 0 ? 0.85 : 0.72);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}

/** Where a shopper walks: to and fro between two points, or round a circle when `r` is set (centre = a). */
export interface Stroll {
  a: [number, number, number];
  b: [number, number, number];
  r?: number;
  speed: number;
  phase: number;
}

const CLOTHES = ['#ff6f5c', '#17a99b', '#ffcf4a', '#fffaf0', '#5a7fd6', '#ff9db5', '#8f6ad0', '#2f3e63'];

/** People out for a stroll: one draw call, positions computed from the clock. Fewer of them on the lower presets. */
export class Shoppers {
  readonly mesh: THREE.InstancedMesh;
  private readonly m = new THREE.Matrix4();

  constructor(private readonly strolls: Stroll[], mat: THREE.Material) {
    const skin = tint('#c98d66');
    const white = tint('#ffffff');
    // The clothes are white so the instance colour dyes them; skin, hair and the bag are dark enough to survive the tint.
    const body = merge([
      paint(new THREE.CylinderGeometry(0.17, 0.33, 1.05, 5, 1, true).deleteAttribute('uv').translate(0, 0.98, 0), () => white),
      boxPart(-0.12, 0.25, 0.08, 0.15, 0.55, 0.18, tint('#3a3f55')),
      boxPart(0.12, 0.25, -0.08, 0.15, 0.55, 0.18, tint('#3a3f55')),
      paint(new THREE.IcosahedronGeometry(0.21, 0).deleteAttribute('uv').translate(0, 1.68, 0), (p) => (p.y > 1.72 ? tint('#4a3226') : skin)),
      boxPart(0.42, 0.62, 0, 0.12, 0.42, 0.36, tint('#ffe9b8')),
    ].map((g) => (g.index ? g.toNonIndexed() : g)));
    this.mesh = new THREE.InstancedMesh(strip(body, ['position', 'normal', 'color']), mat, strolls.length);
    strolls.forEach((_, i) => this.mesh.setColorAt(i, tint(CLOTHES[(i * 5) % CLOTHES.length])));
    // (They wander: the bounds of the first frame would cull them wrongly. The zone they live in does the culling.)
    this.mesh.frustumCulled = false;
    this.update(0);
  }

  update(time: number): void {
    const n = this.strolls.length;
    this.mesh.count = envQuality.low ? Math.ceil(n * 0.35) : envQuality.cheap ? Math.ceil(n * 0.7) : n;
    for (let i = 0; i < this.mesh.count; i++) {
      const { a, b, r, speed, phase } = this.strolls[i];
      const bob = Math.abs(Math.sin(time * speed * 3.4 + i)) * 0.06;
      if (r) {
        const w = phase + (time * speed) / r;
        this.m.makeRotationY(-w + (speed < 0 ? Math.PI : 0)).setPosition(a[0] + Math.cos(w) * r, a[1] + bob, a[2] + Math.sin(w) * r);
      } else {
        const len = Math.hypot(b[0] - a[0], b[2] - a[2]);
        const u = (phase + (time * speed) / (2 * len)) % 1; // one lap = there and back
        const back = u > 0.5;
        const k = back ? 2 - 2 * u : 2 * u;
        this.m.makeRotationY(Math.atan2(b[0] - a[0], b[2] - a[2]) + (back ? Math.PI : 0)).setPosition(a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k + bob, a[2] + (b[2] - a[2]) * k);
      }
      this.mesh.setMatrixAt(i, this.m);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

/** A market stall about 4 m across: counter, posts, striped roof, a warm light band. */
export function kiosk(kit: Kit, x: number, y: number, z: number, a: string, b = C.white): void {
  kit.cyl(x, y, z, 1.9, 1.9, 1.1, C.cream, 8);
  kit.cyl(x, y + 1.1, z, 2.1, 2.1, 0.14, a, 8);
  kit.cyl(x, y + 1.24, z, 1.1, 1.1, 1.5, '#ffd98a', 6, 1.15);
  kit.tent(x, y + 2.7, z, 3, 1.5, a, b);
}

/** A parasol with a round table under it. */
export function parasol(kit: Kit, x: number, y: number, z: number, color: string): void {
  kit.cyl(x, y, z, 0.07, 0.07, 2.5, C.white, 4);
  kit.cyl(x, y + 0.75, z, 0.75, 0.75, 0.1, C.white, 7);
  kit.tent(x, y + 2.2, z, 1.9, 0.75, color, C.white, 8);
}

/** A round planted bed: stone rim, green mound, a ring of blossom. */
export function flowerBed(kit: Kit, x: number, y: number, z: number, r: number, color: string): void {
  kit.lathe(x, z, [[r, y], [r, y + 0.7], [r - 0.45, y + 0.7], [r - 0.45, y + 0.5]], 14, C.cream);
  kit.lathe(x, z, [[r - 0.45, y + 0.5], [r * 0.72, y + 1.05]], 14, color);
  kit.lathe(x, z, [[r * 0.72, y + 1.05], [r * 0.35, y + 1.5], [0, y + 1.6]], 14, C.leaf);
}

/**
 * Plants hanging over an edge: a leafy top and a ragged skirt. `at(u)` gives the edge point for u = 0..1 and (nx, nz) the
 * way the edge faces.
 */
export function trailing(kit: Kit, at: (u: number) => { x: number; y: number; z: number; nx: number; nz: number }, drop: number, seed: number, n = 7): void {
  const pos: number[] = [];
  const idx: number[] = [];
  let top = 0;
  for (let i = 0; i <= n; i++) {
    const p = at(i / n);
    top = p.y;
    const end = i === 0 || i === n;
    const fall = drop * (end ? 0.25 : 0.55 + 0.45 * Math.sin(i * 2.3 + seed) ** 2);
    const lift = end ? 0.1 : 0.45 + 0.2 * Math.sin(i * 1.7 + seed * 2);
    for (const [out, h] of [[-0.5, lift], [0.25, lift - 0.05], [0.32, -fall]]) pos.push(p.x + p.nx * out, p.y + h, p.z + p.nz * out);
  }
  const p = at(0);
  const q = at(1);
  // Wind the faces so they look outwards whichever way the edge runs.
  const flip = (q.x - p.x) * p.nz - (q.z - p.z) * p.nx < 0;
  for (let i = 1; i <= n; i++) for (const k of [0, 1]) {
    const a = (i - 1) * 3 + k;
    if (flip) idx.push(a, a + 3, a + 1, a + 3, a + 4, a + 1);
    else idx.push(a, a + 1, a + 3, a + 3, a + 1, a + 4);
  }
  const c = new THREE.Color();
  kit.add(paint(fromArrays(pos, idx), (v) => c.set(v.y < top - 0.05 ? '#2c8444' : v.x * 7.3 + v.z * 3.1 - Math.floor(v.x * 7.3 + v.z * 3.1) < 0.3 ? '#ff9a8c' : '#62bb5a')), null);
}
