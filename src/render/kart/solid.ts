/**
 * "How deep is this point inside that part?" for the clipping tests. PURE math, only used by tests.
 *
 * Looking for the nearest surface point only works for shallow touches: an arm that goes right THROUGH a head is far
 * from the head's surface. So every rigid part (head, torso, arm, seat, cage...) is turned ONCE into a grid of small cubes ("voxels") that
 * stores the depth below the surface. Parts never deform, so a query later is just: move the point into the
 * part's own space, read the grid. That is cheap enough to check every frame of every animation.
 *
 * Building the grid:
 *  1. Which cubes are inside? Shoot a ray through each row of cubes and count surfaces: +1 entering, -1 leaving.
 *     Above zero = inside. Done along X, Y and Z with a majority vote, because a few parts are open shells.
 *  2. How deep? The exact distance from each inside cube to the nearest outside cube (Felzenszwalb's distance
 *     transform: three passes of a 1D problem, one per axis).
 */
import * as THREE from 'three';

export interface TriMesh {
  pos: ArrayLike<number>;
  index: ArrayLike<number>;
}

/** Squared distance to the nearest zero along one line of `n` cells (Felzenszwalb & Huttenlocher). */
function edtLine(f: Float32Array, n: number, d: Float32Array, v: Int32Array, z: Float32Array): void {
  let k = 0;
  v[0] = 0;
  z[0] = -Infinity;
  z[1] = Infinity;
  for (let q = 1; q < n; q++) {
    let s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
    while (s <= z[k]) {
      k--;
      s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
    }
    k++;
    v[k] = q;
    z[k] = s;
    z[k + 1] = Infinity;
  }
  k = 0;
  for (let q = 0; q < n; q++) {
    while (z[k + 1] < q) k++;
    d[q] = (q - v[k]) ** 2 + f[v[k]];
  }
}

export class Solid {
  readonly min: THREE.Vector3;
  readonly max: THREE.Vector3;
  private readonly n: [number, number, number];
  private readonly depth: Float32Array;

  constructor(meshes: readonly TriMesh[], private readonly h = 0.02) {
    const box = new THREE.Box3();
    const p = new THREE.Vector3();
    for (const m of meshes) for (let i = 0; i + 2 < m.pos.length; i += 3) box.expandByPoint(p.set(m.pos[i], m.pos[i + 1], m.pos[i + 2]));
    if (box.isEmpty()) box.expandByPoint(p.set(0, 0, 0));
    box.expandByScalar(h * 2);
    this.min = box.min;
    this.max = box.max;
    const n = (this.n = [0, 1, 2].map((a) => Math.ceil((box.max.getComponent(a) - box.min.getComponent(a)) / h) + 1) as [number, number, number]);
    const cells = n[0] * n[1] * n[2];
    const votes = new Uint8Array(cells);
    const stride = [1, n[0], n[0] * n[1]];
    const o = [box.min.x, box.min.y, box.min.z];
    for (let axis = 0; axis < 3; axis++) {
      const u = (axis + 1) % 3;
      const w = (axis + 2) % 3;
      // cross[cell] = net number of surfaces met just before this cell on its ray.
      const cross = new Int16Array(cells);
      for (const m of meshes) {
        for (let t = 0; t + 2 < m.index.length; t += 3) {
          const A = m.index[t] * 3;
          const B = m.index[t + 1] * 3;
          const C = m.index[t + 2] * 3;
          // Grid coordinates, nudged a hair so a ray never runs exactly along an edge.
          const au = (m.pos[A + u] - o[u]) / h + 1.37e-4;
          const aw = (m.pos[A + w] - o[w]) / h + 2.91e-4;
          const bu = (m.pos[B + u] - o[u]) / h + 1.37e-4;
          const bw = (m.pos[B + w] - o[w]) / h + 2.91e-4;
          const cu = (m.pos[C + u] - o[u]) / h + 1.37e-4;
          const cw = (m.pos[C + w] - o[w]) / h + 2.91e-4;
          const area = (bu - au) * (cw - aw) - (bw - aw) * (cu - au);
          if (Math.abs(area) < 1e-12) continue;
          const aa = m.pos[A + axis];
          const ba = m.pos[B + axis];
          const ca = m.pos[C + axis];
          for (let iu = Math.ceil(Math.min(au, bu, cu)); iu <= Math.max(au, bu, cu); iu++) {
            for (let iw = Math.ceil(Math.min(aw, bw, cw)); iw <= Math.max(aw, bw, cw); iw++) {
              const e1 = ((bu - iu) * (cw - iw) - (bw - iw) * (cu - iu)) / area;
              const e2 = ((cu - iu) * (aw - iw) - (cw - iw) * (au - iu)) / area;
              const e3 = 1 - e1 - e2;
              if (e1 < 0 || e2 < 0 || e3 < 0) continue;
              const at = Math.ceil((aa * e1 + ba * e2 + ca * e3 - o[axis]) / h);
              if (at < 0 || at >= n[axis]) continue;
              // area > 0: the triangle's outward side faces +axis, so the ray LEAVES here.
              cross[iu * stride[u] + iw * stride[w] + at * stride[axis]] += area > 0 ? -1 : 1;
            }
          }
        }
      }
      for (let iu = 0; iu < n[u]; iu++) for (let iw = 0; iw < n[w]; iw++) {
        let sum = 0;
        for (let i = 0; i < n[axis]; i++) {
          const c = iu * stride[u] + iw * stride[w] + i * stride[axis];
          sum += cross[c];
          if (sum > 0) votes[c]++;
        }
      }
    }
    // Distance (in cells) from every inside cell to the nearest outside one.
    const d = new Float32Array(cells);
    for (let i = 0; i < cells; i++) d[i] = votes[i] >= 2 ? 1e9 : 0;
    const longest = Math.max(...n);
    const f = new Float32Array(longest);
    const r = new Float32Array(longest);
    const v = new Int32Array(longest);
    const z = new Float32Array(longest + 1);
    for (let axis = 0; axis < 3; axis++) {
      const u = (axis + 1) % 3;
      const w = (axis + 2) % 3;
      for (let iu = 0; iu < n[u]; iu++) for (let iw = 0; iw < n[w]; iw++) {
        const base = iu * stride[u] + iw * stride[w];
        let any = false;
        for (let i = 0; i < n[axis]; i++) if ((f[i] = d[base + i * stride[axis]]) > 0) any = true;
        if (!any) continue;
        edtLine(f, n[axis], r, v, z);
        for (let i = 0; i < n[axis]; i++) d[base + i * stride[axis]] = r[i];
      }
    }
    // The surface runs about half a cell outside the first inside cell.
    for (let i = 0; i < cells; i++) d[i] = d[i] > 0 ? (Math.sqrt(d[i]) - 0.5) * h : -0.5 * h;
    this.depth = d;
  }

  /** Depth (m) of a point given in the part's own space; 0 when it is outside. Blends the 8 nearest cells. */
  depthAt(x: number, y: number, z: number): number {
    const { h, n, depth, min } = this;
    const gx = (x - min.x) / h;
    const gy = (y - min.y) / h;
    const gz = (z - min.z) / h;
    const ix = Math.floor(gx);
    const iy = Math.floor(gy);
    const iz = Math.floor(gz);
    if (ix < 0 || iy < 0 || iz < 0 || ix >= n[0] - 1 || iy >= n[1] - 1 || iz >= n[2] - 1) return 0;
    const fx = gx - ix;
    const fy = gy - iy;
    const fz = gz - iz;
    const c = ix + n[0] * (iy + n[1] * iz);
    const Y = n[0];
    const Z = n[0] * n[1];
    const a = (depth[c] * (1 - fx) + depth[c + 1] * fx) * (1 - fy) + (depth[c + Y] * (1 - fx) + depth[c + Y + 1] * fx) * fy;
    const b = (depth[c + Z] * (1 - fx) + depth[c + Z + 1] * fx) * (1 - fy) + (depth[c + Z + Y] * (1 - fx) + depth[c + Z + Y + 1] * fx) * fy;
    const v = a * (1 - fz) + b * fz;
    return v > 0 ? v : 0;
  }
}

/** Points on every triangle of a mesh, on a lattice with about `spacing` metres between them (xyz triples). */
export function sampleTriangles(pos: ArrayLike<number>, index: ArrayLike<number>, spacing: number): number[] {
  const out: number[] = [];
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  for (let t = 0; t + 2 < index.length; t += 3) {
    a.set(pos[index[t] * 3], pos[index[t] * 3 + 1], pos[index[t] * 3 + 2]);
    b.set(pos[index[t + 1] * 3], pos[index[t + 1] * 3 + 1], pos[index[t + 1] * 3 + 2]);
    c.set(pos[index[t + 2] * 3], pos[index[t + 2] * 3 + 1], pos[index[t + 2] * 3 + 2]);
    const longest = Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a));
    const k = Math.min(60, Math.max(1, Math.ceil(longest / spacing)));
    for (let i = 0; i <= k; i++) {
      for (let j = 0; j <= k - i; j++) {
        const u = i / k;
        const v = j / k;
        const w = 1 - u - v;
        out.push(a.x * w + b.x * u + c.x * v, a.y * w + b.y * u + c.y * v, a.z * w + b.z * u + c.z * v);
      }
    }
  }
  return out;
}

/** Points spread over the surface of some meshes, at most one per `spacing`-sized cube (xyz triples). */
export function surfacePoints(meshes: readonly TriMesh[], spacing = 0.025): Float32Array {
  const seen = new Set<string>();
  const out: number[] = [];
  for (const m of meshes) {
    const s = sampleTriangles(m.pos, m.index, spacing);
    for (let i = 0; i < s.length; i += 3) {
      const x = s[i];
      const y = s[i + 1];
      const z = s[i + 2];
      const key = `${Math.floor(x / spacing)},${Math.floor(y / spacing)},${Math.floor(z / spacing)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(x, y, z);
    }
  }
  return new Float32Array(out);
}
