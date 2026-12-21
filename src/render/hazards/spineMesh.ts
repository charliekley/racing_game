/**
 * A soft, bendable tube: necks, tails, whole bodies and legs of the dinosaurs.
 *
 * You give it a handful of control points along a spine (position + half width + half height); it draws one smooth skin
 * over them and can be re-posed every frame. That is how a creature moves without a skeleton file: the spine IS the
 * skeleton, and the skin is rebuilt around it (a few hundred vertices, so it is cheap).
 *
 * Colours are baked once per vertex from (u, v): u = 0..1 from tail to head, v = angle round the body (0 = right side,
 * PI/2 = back, -PI/2 = belly).
 */
import * as THREE from 'three';

export interface SpinePoint { x: number; y: number; z: number; w: number; h: number }

const _t = new THREE.Vector3();
const _side = new THREE.Vector3();
const _up = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);
const _n = new THREE.Vector3();

/** Catmull-Rom interpolation: a smooth curve THROUGH the control values. */
const cr = (a: number, b: number, c: number, d: number, t: number) =>
  0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t);

export class SpineMesh {
  readonly mesh: THREE.Mesh;
  private readonly pos: THREE.BufferAttribute;
  private readonly nor: THREE.BufferAttribute;
  private readonly ring: SpinePoint[];

  constructor(private readonly rings: number, private readonly seg: number, material: THREE.Material, color: (u: number, v: number) => THREE.Color) {
    const count = rings * (seg + 1);
    const g = new THREE.BufferGeometry();
    this.pos = new THREE.BufferAttribute(new Float32Array(count * 3), 3).setUsage(THREE.DynamicDrawUsage) as THREE.BufferAttribute;
    this.nor = new THREE.BufferAttribute(new Float32Array(count * 3), 3).setUsage(THREE.DynamicDrawUsage) as THREE.BufferAttribute;
    const col = new Float32Array(count * 3);
    const idx: number[] = [];
    for (let i = 0; i < rings; i++) {
      for (let j = 0; j <= seg; j++) {
        const c = color(i / (rings - 1), (j / seg) * Math.PI * 2 - Math.PI);
        col.set([c.r, c.g, c.b], (i * (seg + 1) + j) * 3);
        if (i < rings - 1 && j < seg) {
          const a = i * (seg + 1) + j;
          const b = a + seg + 1;
          idx.push(a, a + 1, b, a + 1, b + 1, b);
        }
      }
    }
    g.setAttribute('position', this.pos);
    g.setAttribute('normal', this.nor);
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setIndex(idx);
    this.mesh = new THREE.Mesh(g, material);
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false; // (its owner hides the whole animal when no camera is near)
    this.ring = Array.from({ length: rings }, () => ({ x: 0, y: 0, z: 0, w: 0, h: 0 }));
  }

  /** Wrap the skin round the spine `p` (at least 2 points). */
  pose(p: readonly SpinePoint[]): void {
    const { rings, seg, ring } = this;
    const last = p.length - 1;
    for (let i = 0; i < rings; i++) {
      const f = (i / (rings - 1)) * last;
      const k = Math.min(last - 1, Math.floor(f));
      const t = f - k;
      const a = p[Math.max(0, k - 1)], b = p[k], c = p[k + 1], d = p[Math.min(last, k + 2)];
      const r = ring[i];
      r.x = cr(a.x, b.x, c.x, d.x, t);
      r.y = cr(a.y, b.y, c.y, d.y, t);
      r.z = cr(a.z, b.z, c.z, d.z, t);
      r.w = Math.max(0.01, cr(a.w, b.w, c.w, d.w, t));
      r.h = Math.max(0.01, cr(a.h, b.h, c.h, d.h, t));
    }
    const P = this.pos.array as Float32Array;
    const N = this.nor.array as Float32Array;
    let o = 0;
    for (let i = 0; i < rings; i++) {
      const r = ring[i];
      const a = ring[Math.max(0, i - 1)];
      const b = ring[Math.min(rings - 1, i + 1)];
      _t.set(b.x - a.x, b.y - a.y, b.z - a.z);
      const len = _t.length() || 1;
      _t.divideScalar(len);
      _side.crossVectors(UP, _t);
      // A vertical piece (a leg) has no natural "side": use world x.
      if (_side.lengthSq() < 0.02) _side.set(1, 0, 0);
      _side.normalize();
      _up.crossVectors(_t, _side);
      const taper = (b.w - a.w + b.h - a.h) / 2 / len; // the skin leans where the body gets thinner
      for (let j = 0; j <= seg; j++) {
        const v = (j / seg) * Math.PI * 2 - Math.PI;
        const c = Math.cos(v);
        const s = Math.sin(v);
        P[o] = r.x + _side.x * c * r.w + _up.x * s * r.h;
        P[o + 1] = r.y + _side.y * c * r.w + _up.y * s * r.h;
        P[o + 2] = r.z + _side.z * c * r.w + _up.z * s * r.h;
        _n.set(0, 0, 0).addScaledVector(_side, c / r.w).addScaledVector(_up, s / r.h).normalize().addScaledVector(_t, -taper).normalize();
        N[o] = _n.x;
        N[o + 1] = _n.y;
        N[o + 2] = _n.z;
        o += 3;
      }
    }
    this.pos.needsUpdate = true;
    this.nor.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
  }
}
