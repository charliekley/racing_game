/**
 * Palm Plaza's surroundings (mallOutside.ts, mallAtrium.ts) are drawn but not solid, so nothing in the simulation would
 * notice a balcony hanging into the road. These tests build the real geometry and check every triangle of it against every
 * road (main loop, both second escalator lanes, the lower route), at several moments of the moving parts.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { allRoadSamples, planMallShell } from '../../track/mallPlan';
import { palmPlaza } from '../../track/tracks/palmPlaza';
import { Track, type TrackSample } from '../../sim/track';
import { MallAtrium } from './mallAtrium';
import { HEADROOM, farPalmGeometry, ViewZone } from './mallKit';
import { MallOutside } from './mallOutside';
import { buildShell } from './mallShell';

const track = new Track(palmPlaza);
const mall = palmPlaza.scenery.mall!;
const lines = [track.samples, ...track.branches.map((b) => b.samples)];
const CELL = 16;

interface Tri { a: THREE.Vector3; b: THREE.Vector3; c: THREE.Vector3; from: string }
/** Triangles by map cell (a big one is listed in every cell its bounds touch). */
let grid: Map<string, Tri[]>;
let world: THREE.Group;
let triangles = 0;
const hadDocument = 'document' in globalThis;

/** A canvas that swallows every drawing call: the textures do not matter here, only the shapes. */
function fakeDocument(): unknown {
  const gradient = { addColorStop: () => {} };
  const pixels = (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) });
  const ctx = new Proxy({}, { get: (_t, key) => (key === 'createImageData' ? pixels : String(key).startsWith('create') ? () => gradient : () => {}), set: () => true });
  return { createElement: () => ({ width: 0, height: 0, getContext: () => ctx }), createElementNS: () => ({ style: {} }) };
}

beforeAll(() => {
  if (!hadDocument) (globalThis as { document?: unknown }).document = fakeDocument();
  const plan = planMallShell(track);
  const mat = new THREE.MeshBasicMaterial();
  const mats = { solid: mat, glow: mat, windows: mat, glass: mat };
  const shell = buildShell({ track, group: new THREE.Group(), plan, upper: mall.upper });
  const outside = new MallOutside({ track, mats, water: mat, stream: mat, paving: mat, palm: { geo: farPalmGeometry(), mat }, roofY: plan.roofY });
  const palm = farPalmGeometry(true);
  const atrium = new MallAtrium({
    track, mats, shopfront: mat, fronts: [], water: mat, palm: { geo: palm, far: palm, mat }, walls: shell.walls, upper: mall.upper, roofY: plan.roofY,
    bannered: (_s, y) => y > mall.upper - 0.6 || y < 1, // (a little more than the game asks for)
  });
  world = new THREE.Group().add(outside.group, atrium.group);
  grid = new Map();
  const m = new THREE.Matrix4();
  const file = (moving: boolean) => {
    world.updateMatrixWorld(true);
    world.traverse((o) => {
      const mesh = o as THREE.InstancedMesh;
      if (!mesh.isMesh || (moving && !mesh.isInstancedMesh && mesh.parent!.name !== 'lift' && mesh.parent !== outside.group)) return;
      const pos = mesh.geometry.getAttribute('position');
      const idx = mesh.geometry.index;
      const n = idx ? idx.count : pos.count;
      for (let k = 0; k < (mesh.isInstancedMesh ? mesh.count : 1); k++) {
        m.copy(mesh.matrixWorld);
        if (mesh.isInstancedMesh) {
          const im = new THREE.Matrix4();
          mesh.getMatrixAt(k, im);
          m.multiply(im);
        }
        for (let i = 0; i < n; i += 3) {
          const [a, b, c] = [0, 1, 2].map((j) => new THREE.Vector3().fromBufferAttribute(pos, idx ? idx.getX(i + j) : i + j).applyMatrix4(m));
          const t: Tri = { a, b, c, from: `${mesh.parent!.name}/${mesh.name || mesh.type}` };
          triangles++;
          // (Only the map around the roads matters.)
          for (let cx = Math.floor(Math.max(-220, Math.min(a.x, b.x, c.x)) / CELL); cx <= Math.min(460, Math.max(a.x, b.x, c.x)) / CELL; cx++) {
            for (let cz = Math.floor(Math.max(-360, Math.min(a.z, b.z, c.z)) / CELL); cz <= Math.min(60, Math.max(a.z, b.z, c.z)) / CELL; cz++) {
              const key = `${cx},${cz}`;
              const list = grid.get(key);
              if (list) list.push(t);
              else grid.set(key, [t]);
            }
          }
        }
      }
    });
  };
  file(false);
  for (const time of [7.3, 19.1, 33.7, 58.2]) {
    outside.update(time);
    atrium.update(time);
    file(true);
  }
}, 120_000);

afterAll(() => {
  if (!hadDocument) delete (globalThis as { document?: unknown }).document;
});

const at = (v: THREE.Vector3) => `(${v.x.toFixed(0)}, ${v.y.toFixed(1)}, ${v.z.toFixed(0)})`;

describe('Palm Plaza surroundings', () => {
  it('are finite and stay within their triangle budget', () => {
    world.traverse((o) => {
      const g = (o as THREE.Mesh).geometry;
      if (g) expect(g.getAttribute('position').array.every(Number.isFinite), o.name).toBe(true);
    });
    let once = 0;
    world.traverse((o) => {
      const mesh = o as THREE.InstancedMesh;
      if (mesh.isMesh) once += ((mesh.geometry.index?.count ?? mesh.geometry.getAttribute('position').count) / 3) * (mesh.isInstancedMesh ? mesh.count : 1);
    });
    if (process.env.PRINT_LAPS) console.log('surroundings', once, 'triangles; checked', triangles);
    expect(once).toBeLessThan(110_000);
  });

  it('leave the space over every road free, from kerb to kerb and above the chase camera', () => {
    const hits = new Map<string, string>();
    const box = new THREE.Box3();
    const tri = new THREE.Triangle();
    const local = (v: THREE.Vector3, q: TrackSample, out: THREE.Vector3) => {
      const [dx, dz] = [v.x - q.x, v.z - q.z];
      return out.set(dx * q.rx + dz * q.rz, v.y - q.y, dx * q.tx + dz * q.tz);
    };
    for (const q of allRoadSamples(track)) {
      const half = q.width / 2 + palmPlaza.offroadWidth;
      box.min.set(-half, 0.12, -track.spacing);
      box.max.set(half, HEADROOM - 0.2, track.spacing);
      const cells = new Set<Tri>();
      for (const dx of [-half, 0, half]) for (const dz of [-half, 0, half]) for (const t of grid.get(`${Math.floor((q.x + dx) / CELL)},${Math.floor((q.z + dz) / CELL)}`) ?? []) cells.add(t);
      for (const t of cells) {
        local(t.a, q, tri.a);
        local(t.b, q, tri.b);
        local(t.c, q, tri.c);
        if (box.intersectsTriangle(tri)) hits.set(`${t.from} ${at(t.a)}`, `road at (${q.x.toFixed(0)}, ${q.y.toFixed(1)}, ${q.z.toFixed(0)})`);
      }
    }
    expect([...hits].slice(0, 12)).toEqual([]);
  }, 60_000);

  it('never stand between the chase camera and the road ahead', () => {
    const hits = new Map<string, string>();
    const ray = new THREE.Ray();
    const target = new THREE.Vector3();
    const point = new THREE.Vector3();
    for (const [li, ss] of lines.entries()) {
      const n = ss.length;
      const step = (i: number, metres: number) => {
        const k = i + Math.round(metres / track.spacing);
        return li === 0 ? ss[((k % n) + n) % n] : ss[Math.min(n - 1, Math.max(0, k))];
      };
      for (let i = 0; i < n; i += 2) {
        const back = step(i, -5);
        ray.origin.set(back.x, back.y + 2.4, back.z);
        for (const ahead of [15, 30, 45, 60]) for (const d of [-7, 0, 7]) {
          const q = step(i, ahead);
          target.set(q.x + q.rx * d, q.y + 0.6, q.z + q.rz * d);
          const len = target.distanceTo(ray.origin);
          ray.direction.copy(target).sub(ray.origin).normalize();
          const seen = new Set<string>();
          for (let s = 0; s <= len; s += 4) {
            ray.at(s, point);
            const key = `${Math.floor(point.x / CELL)},${Math.floor(point.z / CELL)}`;
            if (seen.has(key)) continue;
            seen.add(key);
            for (const t of grid.get(key) ?? []) {
              const hit = ray.intersectTriangle(t.a, t.b, t.c, false, point);
              if (hit && hit.distanceTo(ray.origin) < len) hits.set(`${t.from} ${at(t.a)}`, `route ${li}, ${(i * track.spacing).toFixed(0)} m, looking ${ahead} m ahead`);
            }
          }
        }
      }
    }
    expect([...hits].slice(0, 12)).toEqual([]);
  }, 60_000);

  it('hide a zone only from the cameras that cannot see it', () => {
    const zone = new ViewZone((x) => x < 0).put(new THREE.Object3D());
    const camera = new THREE.PerspectiveCamera();
    for (const x of [-5, 5]) {
      camera.position.x = x;
      camera.updateMatrixWorld();
      zone.update(camera);
      expect(zone.children[0].visible).toBe(x < 0);
    }
  });
});
