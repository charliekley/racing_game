/**
 * Draws the dinosaurs of Thunderfoot Park (the rules live in sim/hazards/dinos.ts).
 *
 * Everything that can touch a kart comes straight from the sim: the longnecks' four feet, the rex's jaws, every runner.
 * This file grows an animal around those points: legs reach from the hips to the feet, the body rides above them and
 * leans over the planted ones, necks and tails follow a beat later. No model files: skins are SpineMesh tubes, heads are
 * rounded blobs merged into one mesh.
 *
 * Readability first: a raised foot has a dark patch under it that tightens before the stomp, a stomp throws a ring of
 * dust, and the rex marks its target on the road while it roars.
 */
import * as THREE from 'three';
import { FOOT_RADIUS, BITE_RADIUS, Herd, Longneck, Rex } from '../../sim/hazards/dinos';
import type { Hazard } from '../../sim/hazards/types';
import { blobGeo, matrix, merge, paint } from '../env/geo';
import { noise3, smoothstep } from '../env/noise';
import { SpineMesh, type SpinePoint } from './spineMesh';

/** Animals farther than this (m) from every camera's kart are not drawn at all: the mist hides them anyway. */
const VISIBLE = 330;
type Focus = readonly { x: number; z: number }[] | undefined;
const seen = (x: number, z: number, focus: Focus) => !focus?.length || focus.some((f) => Math.hypot(f.x - x, f.z - z) < VISIBLE);

const lin = (hex: string) => new THREE.Color(hex);
const _c = new THREE.Color();
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/** One rounded lump of a head: an ellipsoid at (x, y, z), painted by height. */
function lump(x: number, y: number, z: number, w: number, h: number, d: number, top: THREE.Color, under = top, rx = 0, detail = 3): THREE.BufferGeometry {
  return paint(blobGeo(detail, 3, 0.02, 1, noise3).applyMatrix4(matrix(x, y, z, w, h, d, 0, rx, 0)), (p) => _c.copy(under).lerp(top, smoothstep(y - h * 0.45, y + h * 0.1, p.y)));
}
function spike(x: number, y: number, z: number, r: number, len: number, color: THREE.Color, rx = 0, rz = 0): THREE.BufferGeometry {
  return paint(new THREE.ConeGeometry(r, len, 7).applyMatrix4(matrix(x, y, z, 1, 1, 1, 0, rx, rz)), () => color).deleteAttribute('uv');
}
const WHITE = lin('#fffbef');
const BLACK = lin('#15121a');
/** Two big cartoon eyes looking forward and out. */
function eyes(x: number, y: number, z: number, r: number, iris: string): THREE.BufferGeometry[] {
  return [-1, 1].flatMap((s) => [
    lump(s * x, y, z, r * 0.62, r, r, WHITE, WHITE, 0, 2),
    lump(s * (x + r * 0.34), y, z + r * 0.42, r * 0.4, r * 0.62, r * 0.62, lin(iris), lin(iris), 0, 2),
    lump(s * (x + r * 0.5), y, z + r * 0.62, r * 0.34, r * 0.4, r * 0.4, BLACK, BLACK, 0, 2),
    lump(s * (x + r * 0.72), y + r * 0.3, z + r * 0.82, r * 0.14, r * 0.15, r * 0.14, WHITE, WHITE, 0, 1),
  ]);
}
/** Merge parts that may or may not be indexed (cones are, blobs are): `merge` needs them alike. */
const fuse = (parts: THREE.BufferGeometry[]) => merge(parts.map((g) => (g.index ? g : g.setIndex(Array.from({ length: g.getAttribute('position').count }, (_, i) => i)))));

/** Flat ring of dust that grows and fades: one per foot. */
class Dust {
  readonly mesh: THREE.InstancedMesh;
  private readonly m = new THREE.Matrix4();
  constructor(readonly count: number) {
    const puffs: THREE.BufferGeometry[] = [];
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      puffs.push(paint(blobGeo(1, i, 0.15, 1.5, noise3).applyMatrix4(matrix(Math.cos(a), 0.14, Math.sin(a), 0.3, 0.24, 0.3)), () => _c.set('#cdb48a')));
    }
    this.mesh = new THREE.InstancedMesh(merge(puffs), new THREE.MeshLambertMaterial({ vertexColors: true, transparent: true, opacity: 0.72, depthWrite: false }), count);
    this.mesh.frustumCulled = false;
  }
  /** `age` seconds since the stomp; hidden when it is over. */
  set(i: number, x: number, y: number, z: number, age: number, size: number): void {
    const on = age >= 0 && age < 0.7;
    const r = on ? size * (0.8 + 2.2 * Math.sqrt(age / 0.7)) : 0;
    const h = on ? size * 1.3 * (1 - age / 0.7) : 0;
    this.mesh.setMatrixAt(i, this.m.makeScale(r, h, r).setPosition(x, y, z));
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

/** Dark discs on the ground: where a foot is about to land. */
function discs(count: number, color: string): THREE.InstancedMesh {
  const m = new THREE.InstancedMesh(new THREE.CircleGeometry(1, 28).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.42, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }), count);
  m.frustumCulled = false;
  return m;
}

// ---------------------------------------------------------------------------------------------------------------

/** Spine of a longneck, tail tip to the base of the skull: along the body, height, half width, half height (m, scale 1). */
const NECK_SPINE = [
  [-22, 5.6, 0.1, 0.1], [-18, 6.6, 0.42, 0.42], [-13.5, 8.2, 0.95, 1.0], [-9.5, 9.6, 1.9, 2.0], [-5, 10.4, 3.1, 2.85], [0, 10.7, 3.6, 3.1],
  [4.6, 10.6, 3.1, 2.8], [7.8, 11.6, 1.95, 2.0], [10.2, 13.4, 1.25, 1.3], [12.4, 15.2, 1.0, 1.02], [14.6, 16.2, 0.88, 0.9], [16.2, 16.3, 0.8, 0.8],
] as const;

interface Hide { back: string; flank: string; belly: string; spot: string }
const HIDES: Hide[] = [
  { back: '#1f7f86', flank: '#46b7a6', belly: '#f4e7b8', spot: '#ffb14a' },
  { back: '#7a4fa3', flank: '#b088cf', belly: '#f7e3cf', spot: '#ffd36b' },
];

class LongneckModel {
  readonly group = new THREE.Group();
  private readonly spine: SpineMesh;
  private readonly legs: SpineMesh[] = [];
  private readonly toes: THREE.Mesh[] = [];
  private readonly head: THREE.Mesh;
  private readonly dust: Dust;
  private readonly marks: THREE.InstancedMesh;
  private readonly m = new THREE.Matrix4();
  private readonly down = [9, 9, 9, 9];
  private readonly was = [false, false, false, false];
  private last = Number.NaN;

  constructor(private readonly h: Longneck, hide: Hide) {
    const skin = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72 });
    const [back, flank, belly, spot] = [lin(hide.back), lin(hide.flank), lin(hide.belly), lin(hide.spot)];
    // Hand-scattered round spots, measured in metres on the skin so they stay round from the tail to the neck.
    const dots = Array.from({ length: 46 }, (_, i) => ({ along: 5 + noise3(i, 1, 1, 9) * 27 + (i % 7) * 0.7, v: 0.15 + noise3(i, 5, 2, 9) * 2.85, r: 0.45 + noise3(i, 9, 3, 9) * 0.95 }));
    const tone = (u: number, v: number) => {
      const s = Math.sin(v);
      _c.copy(belly).lerp(flank, smoothstep(-0.75, -0.35, s)).lerp(back, smoothstep(0.25, 0.85, s));
      const girth = 0.4 + 3 * Math.sin(Math.PI * Math.min(1, u * 1.15)) ** 2;
      let near = 0;
      for (const d of dots) near = Math.max(near, smoothstep(d.r * (0.35 + girth / 4), d.r * (0.35 + girth / 4) - 0.35, Math.hypot(u * 40 - d.along, (v - d.v) * girth)));
      _c.lerp(spot, near * 0.9);
      return _c.multiplyScalar(0.94 + 0.12 * noise3(u * 60, v * 3, 1, 2));
    };
    this.spine = new SpineMesh(110, 32, skin, tone);
    this.group.add(this.spine.mesh);
    for (let i = 0; i < 4; i++) {
      const leg = new SpineMesh(30, 18, skin, (u, v) => {
        // Flank colour at the hip, darker "socks", and wrinkle bands round the knee and ankle.
        _c.copy(flank).lerp(back, smoothstep(0.35, 0.95, u) * 0.85);
        const crease = Math.max(0, Math.sin(u * 46 + Math.sin(v * 2) * 0.7)) ** 6 * (smoothstep(0.42, 0.5, u) * smoothstep(0.66, 0.58, u) + smoothstep(0.78, 0.84, u));
        return _c.multiplyScalar(1 - 0.28 * crease);
      });
      this.legs.push(leg);
      // The sole and three big toenails.
      const pad = fuse([
        paint(new THREE.CylinderGeometry(1.12, 1.34, 0.7, 18).translate(0, 0.35, 0), () => _c.copy(back).multiplyScalar(0.8)).deleteAttribute('uv'),
        ...[-0.62, 0, 0.62].map((a) => lump(Math.sin(a) * 1.16, 0.3, Math.cos(a) * 1.16, 0.3, 0.32, 0.24, WHITE, lin('#d9cda6'), 0, 2)),
      ]);
      const toe = new THREE.Mesh(pad, skin);
      toe.castShadow = true;
      this.toes.push(toe);
      this.group.add(leg.mesh, toe);
    }
    const head = fuse([
      lump(0, 0.1, 0.35, 0.98, 0.86, 1.15, back, flank), lump(0, -0.12, 1.45, 0.86, 0.6, 1.0, flank, belly),
      lump(0, -0.42, 1.3, 0.76, 0.34, 1.02, belly), // chin
      lump(-0.32, 0.26, 2.12, 0.14, 0.12, 0.14, back, back, 0, 1), lump(0.32, 0.26, 2.12, 0.14, 0.12, 0.14, back, back, 0, 1), // nostrils
      lump(0, 0.92, 0.1, 0.4, 0.42, 0.78, spot, spot, -0.25), // crest
      ...eyes(0.72, 0.42, 0.72, 0.42, '#5b3414'),
      ...[-1, 1].map((s) => lump(s * 0.7, -0.12, 1.12, 0.2, 0.13, 0.24, lin('#ff9c8f'), lin('#ff9c8f'), 0, 2)), // cheeks
    ]);
    this.head = new THREE.Mesh(head, skin);
    this.head.castShadow = true;
    this.dust = new Dust(4);
    this.marks = discs(4, '#1b1408');
    this.group.add(this.head, this.dust.mesh, this.marks);
  }

  update(time: number, focus: Focus): void {
    const { h } = this;
    const b = h.body(time);
    this.group.visible = seen(b.x, b.z, focus);
    const dt = Number.isFinite(this.last) ? Math.max(0, Math.min(0.1, time - this.last)) : 0;
    this.last = time;
    const feet = h.feet(time);
    feet.forEach((f, i) => {
      this.down[i] += dt;
      if (this.was[i] && !f.falling) this.down[i] = 0; // it has just landed
      this.was[i] = f.falling;
    });
    if (!this.group.visible) return;
    const k = h.scale;
    const fx = Math.sin(b.yaw);
    const fz = Math.cos(b.yaw);
    // World position of a point given along the body, up, and to the body's right.
    const at = (along: number, y: number, side: number, w: number, hh: number): SpinePoint =>
      ({ x: b.x + fx * along + fz * side, y: b.y + y, z: b.z + fz * along - fx * side, w, h: hh });

    // Weight shift: the body leans away from the raised foot, dips when it slams and breathes in between.
    let lean = 0;
    let sag = 0.12 * Math.sin(time * 1.5);
    feet.forEach((f, i) => {
      const up = f.lift / (3.4 * k);
      lean -= up * (i === 0 || i === 3 ? -1 : 1) * 0.55;
      const since = this.down[i];
      if (since < 0.6) sag -= 0.5 * Math.exp(-since * 6) * Math.cos(since * 18);
    });
    const pts = NECK_SPINE.map(([along, y, w, hh], i) => {
      const tail = Math.max(0, (3 - i) / 3);
      const neck = Math.max(0, (i - 6) / 5);
      const sway = tail * tail * 3.4 * Math.sin(time * 1.1 - tail * 1.4) + neck * neck * 2.2 * Math.sin(time * 0.62 + 0.6) + lean * (1 - neck) * (1 - tail);
      // A straddling longneck bends down to look at the racers coming towards it; a walking one carries its head high and nods.
      const bow = h.mode === 'straddle' ? neck * neck * (-3.6 + 0.8 * Math.sin(time * 0.8)) : neck * 0.5 * Math.sin(b.walk * 0.9);
      return at(along * k, (y + bow + sag * (1 - tail)) * k, sway * k, w * k * (h.mode === 'straddle' ? 1.08 : 1), hh * k);
    });
    this.spine.pose(pts);

    feet.forEach((f, i) => {
      const front = i === 0 || i === 2;
      const sd = i === 0 || i === 3 ? -1 : 1;
      const hip = at((front ? 4.3 : -4.6) * k, (9.1 + sag) * k, (sd * 2.2 + lean) * k, 1.95 * k, 2.05 * k);
      const fy = f.y + f.lift;
      const lift = f.lift / (3.4 * k);
      // The knee comes forward (front legs) or back (rear legs) as the foot goes up.
      const knee = { x: mix(hip.x, f.x, 0.52) + fx * lift * (front ? 2 : -1.4), y: mix(hip.y, fy, 0.5) + lift * 0.8, z: mix(hip.z, f.z, 0.52) + fz * lift * (front ? 2 : -1.4) };
      this.legs[i].pose([
        { ...hip, y: hip.y + 2.2 * k, w: 0.05, h: 0.05 }, { ...hip, y: hip.y + 1.1 * k, w: 1.5 * k, h: 1.7 * k }, hip,
        { x: mix(hip.x, knee.x, 0.6), y: mix(hip.y, knee.y, 0.6), z: mix(hip.z, knee.z, 0.6), w: 1.55 * k, h: 1.6 * k },
        { ...knee, w: 1.18 * k, h: 1.2 * k },
        { x: mix(knee.x, f.x, 0.62), y: mix(knee.y, fy, 0.62), z: mix(knee.z, f.z, 0.62), w: 1.0 * k, h: 1.0 * k },
        { x: f.x, y: fy + 0.4 * k, z: f.z, w: 1.12 * k, h: 1.12 * k },
      ]);
      const toe = this.toes[i];
      toe.position.set(f.x, fy, f.z);
      toe.rotation.set(0, b.yaw, 0);
      toe.scale.setScalar(k);
      this.dust.set(i, f.x, f.y + 0.05, f.z, this.down[i], FOOT_RADIUS * k * 1.25);
      // The landing mark: wide and faint high up, tight and dark just before the stomp.
      const r = f.lift > 0.25 ? FOOT_RADIUS * k * (1.15 + 0.5 * Math.min(1, lift)) : 0;
      this.marks.setMatrixAt(i, this.m.makeScale(r, 1, r).setPosition(f.x, f.y + 0.09, f.z));
    });
    this.marks.instanceMatrix.needsUpdate = true;

    const tip = pts[pts.length - 1];
    const prev = pts[pts.length - 3];
    this.head.position.set(tip.x, tip.y, tip.z);
    this.head.scale.setScalar(1.28 * k);
    this.head.rotation.set(h.mode === 'straddle' ? 0.32 : 0.12, Math.atan2(tip.x - prev.x, tip.z - prev.z), 0.12 * Math.sin(time * 0.9), 'YXZ');
  }

  dispose(): void {
    this.spine.dispose();
    this.legs.forEach((l) => l.dispose());
  }
}

// ---------------------------------------------------------------------------------------------------------------

/** Rex poses, tail tip to skull: [along, height, half width, half height] standing, rearing up, and biting (hips move forward). */
const REX_STAND = [[-10.5, 5.2, 0.08, 0.08], [-7.6, 5.4, 0.42, 0.45], [-4.6, 5.8, 0.95, 1.05], [-1.6, 6.2, 1.55, 1.7], [0.9, 6.5, 1.75, 1.95], [3.2, 7.2, 1.45, 1.6], [4.9, 8.6, 1.05, 1.15], [6.0, 9.6, 0.95, 1.0]];
const REX_REAR = [[-10.2, 3.4, 0.08, 0.08], [-7.6, 4.0, 0.42, 0.45], [-4.7, 4.9, 0.95, 1.05], [-1.7, 5.9, 1.55, 1.7], [0.4, 7.0, 1.75, 1.95], [1.9, 8.8, 1.45, 1.6], [2.7, 10.8, 1.05, 1.15], [3.6, 12.2, 0.95, 1.0]];
const REX_BITE = [[-4.6, 9.0, 0.08, 0.08], [-1.8, 8.4, 0.42, 0.45], [0.9, 7.6, 0.95, 1.05], [3.7, 6.6, 1.55, 1.7], [6.0, 5.9, 1.75, 1.95], [8.2, 5.0, 1.45, 1.6], [10.4, 4.0, 1.05, 1.15], [12.2, 3.1, 0.95, 1.0]];

class RexModel {
  readonly group = new THREE.Group();
  private readonly spine: SpineMesh;
  private readonly legs: SpineMesh[] = [];
  private readonly arms: THREE.Mesh;
  private readonly feet: THREE.Mesh[] = [];
  private readonly skull: THREE.Mesh;
  private readonly jaw: THREE.Mesh;
  private readonly mark: THREE.Mesh;
  private readonly dust = new Dust(1);
  private bitten = 9;
  private wasDown = false;
  private last = Number.NaN;

  constructor(private readonly h: Rex) {
    const skin = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.66 });
    const back = lin('#8f2438'), flank = lin('#dd5a3f'), belly = lin('#ffd9a0'), stripe = lin('#4a1330'), gum = lin('#a32c48'), claw = lin('#fff0cf');
    this.spine = new SpineMesh(56, 18, skin, (u, v) => {
      const s = Math.sin(v);
      _c.copy(belly).lerp(flank, smoothstep(-0.6, -0.15, s)).lerp(back, smoothstep(0.15, 0.8, s));
      const bands = Math.sin(u * 46 + 1.2 * Math.cos(v * 2) + 2 * noise3(u * 9, v, 0, 3));
      return _c.lerp(stripe, smoothstep(0.35, 0.75, bands) * smoothstep(-0.1, 0.55, s) * 0.9);
    });
    this.group.add(this.spine.mesh);
    for (let i = 0; i < 2; i++) {
      const leg = new SpineMesh(16, 12, skin, (u) => _c.copy(flank).lerp(back, 0.5 * smoothstep(0.1, 0.8, u)));
      const foot = new THREE.Mesh(fuse([
        lump(0, 0.36, 0.35, 0.72, 0.4, 1.0, back, stripe),
        ...[-0.5, 0, 0.5].flatMap((a) => [lump(Math.sin(a) * 1.25, 0.26, 0.4 + Math.cos(a) * 1.05, 0.28, 0.28, 0.6, back, stripe, 0, 2), spike(Math.sin(a) * 1.55, 0.24, 0.55 + Math.cos(a) * 1.55, 0.16, 0.6, claw, 1.75)]),
      ]), skin);
      foot.castShadow = true;
      this.legs.push(leg);
      this.feet.push(foot);
      this.group.add(leg.mesh, foot);
    }
    this.arms = new THREE.Mesh(fuse([-1, 1].flatMap((s) => [
      lump(s * 1.35, -0.75, 0.5, 0.26, 0.62, 0.28, flank, flank, 0.5, 2), lump(s * 1.3, -1.2, 0.95, 0.2, 0.2, 0.46, flank, flank, 0, 2),
      spike(s * 1.2, -1.26, 1.5, 0.09, 0.36, claw, 1.9), spike(s * 1.42, -1.26, 1.5, 0.09, 0.36, claw, 1.9),
    ])), skin);
    const teeth = (y: number, flip: number, zs: number[]) => [-1, 1].flatMap((s) => zs.map((z, i) => spike(s * (0.98 - 0.13 * i), y, z, 0.17, 0.52, claw, flip ? Math.PI : 0)));
    this.skull = new THREE.Mesh(fuse([
      lump(0, 0.35, 0.3, 1.32, 1.12, 1.4, back, flank), lump(0, 0.14, 1.75, 1.1, 0.82, 1.45, back, flank), lump(0, 0.28, 2.75, 0.86, 0.6, 0.72, flank),
      lump(0, -0.4, 1.7, 0.92, 0.2, 1.4, gum),
      ...[-1, 1].flatMap((s) => [
        lump(s * 0.78, 1.18, 0.86, 0.36, 0.26, 0.66, stripe, stripe, 0.25, 2), // angry brow
        lump(s * 0.38, 0.7, 3.2, 0.15, 0.13, 0.17, stripe, stripe, 0, 1),
      ]),
      ...eyes(0.94, 0.78, 0.95, 0.42, '#ffc21a'),
      ...teeth(-0.58, 1, [0.9, 1.45, 2.0, 2.5]), spike(-0.3, -0.52, 3.1, 0.15, 0.46, claw, Math.PI), spike(0.3, -0.52, 3.1, 0.15, 0.46, claw, Math.PI),
      ...[0, 1, 2].map((i) => spike(0, 1.55 - i * 0.12, 0.2 - i * 0.62, 0.24, 0.6, stripe, -0.5)),
    ]), skin);
    this.jaw = new THREE.Mesh(fuse([
      lump(0, -0.32, 1.45, 0.94, 0.4, 1.6, flank, belly), lump(0, -0.04, 1.6, 0.6, 0.16, 1.15, lin('#ff7f8f')),
      ...teeth(0.12, 0, [1.1, 1.65, 2.2]), spike(-0.25, 0.1, 2.8, 0.13, 0.4, claw), spike(0.25, 0.1, 2.8, 0.13, 0.4, claw),
    ]), skin);
    this.skull.add(this.jaw);
    // The target: a ring of claw marks that pulses on the road while it roars.
    const rake = [lump(0, 0, 0, 0, 0, 0, claw, claw, 0, 0)];
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      rake.push(paint(new THREE.CircleGeometry(0.2, 3).rotateX(-Math.PI / 2).applyMatrix4(matrix(Math.cos(a) * 0.86, 0, Math.sin(a) * 0.86, 0.8, 1, 1.7, -a)), () => claw).deleteAttribute('uv'));
    }
    rake.push(paint(new THREE.CircleGeometry(0.42, 24).rotateX(-Math.PI / 2), () => claw).deleteAttribute('uv'));
    rake.push(paint(new THREE.RingGeometry(0.84, 1, 40).rotateX(-Math.PI / 2), () => claw).deleteAttribute('uv'));
    this.mark = new THREE.Mesh(fuse(rake), new THREE.MeshBasicMaterial({ color: new THREE.Color('#ff2a12').multiplyScalar(2.2), transparent: true, opacity: 0.95, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
    this.mark.renderOrder = 3;
    for (const m of [this.skull, this.jaw, this.arms]) m.castShadow = true;
    this.group.add(this.skull, this.arms, this.mark, this.dust.mesh);
  }

  update(time: number, focus: Focus): void {
    const p = this.h.pose(time);
    const [x, y, z, yaw] = [Number(p.standX), Number(p.standY), Number(p.standZ), Number(p.yaw)];
    const s = this.h.strike(time);
    const dt = Number.isFinite(this.last) ? Math.max(0, Math.min(0.1, time - this.last)) : 0;
    this.last = time;
    this.bitten += dt;
    if (s > 0.95 && !this.wasDown) this.bitten = 0;
    this.wasDown = s > 0.95;
    this.group.visible = seen(x, z, focus);
    if (!this.group.visible) return;
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    const to = s < 0 ? REX_REAR : REX_BITE;
    const k = Math.abs(s);
    // While it waits it shifts its weight and swings its head along the road, following the racers.
    const calm = 1 - k;
    const look = calm * 1.1 * Math.sin(time * 0.8);
    const shake = s < -0.9 ? 0.16 * Math.sin(time * 46) : 0; // the roar
    const pts = REX_STAND.map((a, i): SpinePoint => {
      const u = i / (REX_STAND.length - 1);
      const along = mix(a[0], to[i][0], k);
      const h = mix(a[1], to[i][1], k) + calm * 0.12 * Math.sin(time * 2 + u * 3);
      const side = (1 - u) ** 2 * 1.9 * Math.sin(time * 1.7 - u * 4) * (0.4 + 0.6 * calm) + u ** 3 * look + (i > 5 ? shake : 0);
      return { x: x + fx * along + fz * side, y: y + h, z: z + fz * along - fx * side, w: a[2], h: a[3] };
    });
    this.spine.pose(pts);
    const hip = pts[3];
    const lunge = Math.max(0, s);
    [-1, 1].forEach((sd, i) => {
      // It steps into the bite with its right foot; the left one stays on its toes.
      const step = lunge * (i ? 6.6 : 1.4) - (i ? 0.3 : 0.5);
      const raise = i ? Math.sin(Math.PI * Math.min(1, lunge)) * (lunge < 1 ? 1.1 : 0) : 0;
      const f = { x: x + fx * step + fz * sd * 1.75, y: y + raise, z: z + fz * step - fx * sd * 1.75 };
      const h = { x: hip.x + fz * sd * 1.15, y: hip.y - 0.2, z: hip.z - fx * sd * 1.15 };
      const q = (u: number, fwd: number, up: number, w: number): SpinePoint => ({ x: mix(h.x, f.x, u) + fx * fwd, y: mix(h.y, f.y + 0.4, u) + up, z: mix(h.z, f.z, u) + fz * fwd, w, h: w * 1.12 });
      this.legs[i].pose([q(0, 0, 0.7, 1.1), q(0.12, 0.25, 0, 1.35), q(0.45, 1.15, 0.2, 0.92), q(0.72, -0.55, 0.15, 0.5), q(0.93, -0.25, 0, 0.44), q(1, 0, 0, 0.5)]);
      this.feet[i].position.set(f.x, f.y, f.z);
      this.feet[i].rotation.y = yaw;
    });
    const chest = pts[5];
    this.arms.position.set(chest.x, chest.y, chest.z);
    this.arms.rotation.set(0.25 * Math.sin(time * 5) * calm, yaw, 0);
    const tip = pts[7];
    this.skull.position.set(tip.x, tip.y, tip.z);
    this.skull.scale.setScalar(1.18);
    this.skull.rotation.set(s < 0 ? -0.62 * k : 0.62 * k + 0.08, yaw + look * 0.3 + shake * 0.4, 0, 'YXZ');
    // Jaws: wide open for the roar and on the way down, shut the moment they land.
    this.jaw.rotation.x = s < 0 ? 0.85 * k : this.bitten < 0.35 ? 0.05 : 0.12 + 0.7 * k * (1 - k) * 4 + 0.06 * Math.sin(time * 2.4);
    const warn = p.phase === 'warn';
    this.mark.visible = warn;
    if (warn) {
      const pulse = 1 + 0.1 * Math.sin(time * 16);
      this.mark.position.set(Number(p.x), Number(p.y) + 0.12, Number(p.z));
      this.mark.scale.setScalar(BITE_RADIUS * pulse * mix(1.5, 1, Math.min(1, p.t * 1.6)));
      this.mark.rotation.y = time * 1.2;
    }
    this.dust.set(0, Number(p.x), Number(p.y) + 0.05, Number(p.z), this.bitten, 1.7);
  }

  dispose(): void {
    this.spine.dispose();
    this.legs.forEach((l) => l.dispose());
  }
}

// ---------------------------------------------------------------------------------------------------------------

/** All runners of all herds: one body, two leg meshes, instanced. */
class RunnerModel {
  readonly group = new THREE.Group();
  private readonly body: THREE.InstancedMesh;
  private readonly legs: THREE.InstancedMesh[];
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly e = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly v = new THREE.Vector3();
  private readonly one = new THREE.Vector3(1, 1, 1);
  private readonly zero = new THREE.Matrix4().makeScale(0, 0, 0);

  constructor(private readonly herds: Herd[]) {
    const n = herds.reduce((sum, h) => sum + h.count, 0);
    const skin = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7 });
    const w = lin('#ffffff'), cream = lin('#fff3d2'), dark = lin('#55506a');
    const tail = Array.from({ length: 6 }, (_, i) => lump(0, 1.25 + i * 0.05, -0.65 - i * 0.34, 0.27 - i * 0.042, 0.25 - i * 0.04, 0.32, w, cream, 0, 2));
    const neck = Array.from({ length: 5 }, (_, i) => lump(0, 1.42 + i * 0.2, 0.5 + i * 0.12, 0.2 - i * 0.012, 0.2, 0.2, w, cream, 0, 2));
    this.body = new THREE.InstancedMesh(fuse([
      lump(0, 1.25, 0, 0.42, 0.44, 0.78, w, cream), ...tail, ...neck,
      lump(0, 2.34, 1.1, 0.3, 0.27, 0.36, w, cream), lump(0, 2.25, 1.5, 0.2, 0.13, 0.3, lin('#ffb347')), // head and beak
      ...eyes(0.24, 2.42, 1.16, 0.15, '#2b1a4a'),
      ...[0, 1, 2].map((i) => lump(0, 2.66 - i * 0.05, 0.98 - i * 0.16, 0.05, 0.24, 0.1, dark, dark, -0.7, 1)), // a feathery quiff
      ...[-1, 1].map((s) => lump(s * 0.34, 1.2, 0.46, 0.08, 0.26, 0.12, w, w, 0.6, 1)),
    ]), skin, n);
    // A leg with its hip at the origin, foot 1.05 m below.
    const leg = () => fuse([lump(0, -0.22, 0.02, 0.17, 0.34, 0.22, w, w, 0.25, 2), lump(0, -0.62, -0.06, 0.08, 0.32, 0.09, dark, dark, -0.3, 1), lump(0, -0.98, 0.12, 0.11, 0.07, 0.24, dark, dark, 0, 1)]);
    this.legs = [new THREE.InstancedMesh(leg(), skin, n), new THREE.InstancedMesh(leg(), skin, n)];
    const colors = ['#ffd23f', '#ff8a5c', '#8fd14f', '#ff9ecb', '#5fc9e8', '#c9a2ff'];
    for (let i = 0; i < n; i++) for (const m of [this.body, ...this.legs]) m.setColorAt(i, lin(colors[i % colors.length]));
    for (const m of [this.body, ...this.legs]) {
      m.frustumCulled = false;
      m.castShadow = true;
      this.group.add(m);
    }
  }

  update(time: number, focus: Focus): void {
    let i = 0;
    let any = false;
    for (const h of this.herds) {
      const near = seen(Number(h.pose(time).x), Number(h.pose(time).z), focus);
      for (const r of h.runners(time)) {
        if (r.hidden || !near) {
          for (const m of [this.body, ...this.legs]) m.setMatrixAt(i, this.zero);
        } else {
          any = true;
          const stride = r.run * 1.75 + i;
          const yaw = Math.atan2(r.dirX, r.dirZ);
          const hop = Math.abs(Math.sin(stride)) * 0.3;
          const base = new THREE.Matrix4().compose(this.v.set(r.x, r.y + hop, r.z), this.q.setFromEuler(this.e.set(0.1 * Math.sin(stride * 2), yaw, 0)), this.one.setScalar(1.12));
          this.body.setMatrixAt(i, base);
          this.legs.forEach((leg, side) => {
            const swing = Math.sin(stride + side * Math.PI);
            this.m.compose(this.v.set(side ? 0.24 : -0.24, 1.05 - hop * 0.3, 0), this.q.setFromEuler(this.e.set(-swing * 0.95, 0, 0)), this.one.setScalar(1));
            leg.setMatrixAt(i, this.m.premultiply(base));
          });
        }
        i++;
      }
    }
    this.group.visible = any;
    for (const m of [this.body, ...this.legs]) m.instanceMatrix.needsUpdate = true;
  }
}

/** Every dinosaur on the track. */
export class DinoView {
  private readonly group = new THREE.Group();
  private readonly models: { group: THREE.Group; update(time: number, focus: Focus): void; dispose?(): void }[] = [];

  constructor(private readonly scene: THREE.Scene, hazards: Hazard[]) {
    let n = 0;
    for (const h of hazards) {
      if (h instanceof Longneck) this.models.push(new LongneckModel(h, HIDES[n++ % HIDES.length]));
      if (h instanceof Rex) this.models.push(new RexModel(h));
    }
    const herds = hazards.filter((h): h is Herd => h instanceof Herd);
    if (herds.length) this.models.push(new RunnerModel(herds));
    for (const m of this.models) this.group.add(m.group);
    scene.add(this.group);
    this.update(0);
  }

  update(time: number, focus?: Focus): void {
    for (const m of this.models) m.update(time, focus);
  }

  dispose(): void {
    this.scene.remove(this.group);
    this.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      m.geometry.dispose();
      (m.material as THREE.Material).dispose();
    });
    for (const m of this.models) m.dispose?.();
  }
}
