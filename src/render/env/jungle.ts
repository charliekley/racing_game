/**
 * Thunderfoot Park's jungle and buildings (looks only; the solid trunks come from the scenery plan).
 *
 *  - GIANTS: buttressed jungle trees with flat umbrella crowns that reach over the road, and hanging vines.
 *  - UNDERGROWTH: ferns, paddle leaves and glowing blooms crowding the verges.
 *  - THE FOSSIL: a colossal skeleton you race through: vertebrae overhead, ribs down both sides, out through the skull.
 *  - THE PARK: a stone and tusk gate with fire bowls, tall paddock fences with warning lamps (one has a rex-sized hole).
 *  - FAR AWAY: a smoking volcano, green karst towers, and flying reptiles circling over it all.
 *
 * Static pieces are baked into per-cell batches (see batch.ts), so the whole jungle is a few draw calls per view.
 */
import * as THREE from 'three';
import { planScenery } from '../../track/sceneryPlan';
import type { Track } from '../../sim/track';
import { seededRandom } from '../textures';
import { ChunkBatch, envQuality } from './batch';
import { blobGeo, latheGeo, matrix, merge, paint, ribbonGeo, tubeGeo } from './geo';
import { propMaterial } from './materials';
import { noise3, smoothstep } from './noise';

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const TAU = Math.PI * 2;
const WHITE = new THREE.Color('#ffffff');
/** A smooth tube through a few points: bones and tusks. */
function curveTube(pts: THREE.Vector3[], radii: number[], rings: number, seg: number): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(pts);
  const path = Array.from({ length: rings }, (_, i) => curve.getPoint(i / (rings - 1)));
  const at = (u: number) => { const f = u * (radii.length - 1); const k = Math.min(radii.length - 2, Math.floor(f)); return radii[k] + (radii[k + 1] - radii[k]) * (f - k); };
  return tubeGeo(path, path.map((_, i) => at(i / (rings - 1))), seg);
}
const _c = new THREE.Color();
const hex = (h: string) => new THREE.Color(h);
const flat = (color: string, shade = 0.25) => {
  const c = hex(color);
  return (_p: THREE.Vector3, n: THREE.Vector3) => _c.copy(c).multiplyScalar(1 - shade + shade * (n.y * 0.5 + 0.5) * 1.4);
};
/** Old bone: ivory on top, mossy brown in the creases and near the ground. */
const bone = (p: THREE.Vector3, n: THREE.Vector3) =>
  _c.set('#cba27a').lerp(hex('#fff0d2'), smoothstep(-0.7, 0.5, n.y) * 0.7 + 0.3 * noise3(p.x * 0.7, p.y * 0.7, p.z * 0.7, 4)).lerp(hex('#9a8f52'), smoothstep(1.6, -0.8, p.y) * 0.4);

/** One giant tree at its real size, foot at the origin. */
function giantTree(radius: number, height: number, seed: number): THREE.BufferGeometry {
  const r = seededRandom(seed);
  const parts: THREE.BufferGeometry[] = [];
  const turn = r() * TAU;
  // The trunk: plank-like buttress roots that melt into a column, slightly swollen again under the crown.
  const profile: [number, number][] = [[1.55, -2], [1.35, 0], [1.02, 0.05], [0.8, 0.13], [0.7, 0.3], [0.62, 0.6], [0.66, 0.9], [0.9, 1.0]].map(([w, t]) => [w * radius, t < 0 ? t : t * height]);
  parts.push(paint(latheGeo(profile, 20, (a, t) => 1 + 1.15 * Math.abs(Math.cos(a * 2.5 + turn)) ** 5 * Math.max(0, 1 - t * 1.9) ** 2), (p) => {
    const bark = 0.72 + 0.4 * noise3(p.x * 1.6, p.y * 0.18, p.z * 1.6, 7);
    _c.set('#6b4a35').multiplyScalar(bark);
    return _c.lerp(hex('#5f8f3a'), smoothstep(7, 0, p.y) * 0.55 * noise3(p.x, p.y, p.z, 3) + 0.12); // moss climbs the roots
  }));
  // The crown: wide flat plates of leaves on a few boughs. Some trees are in flower.
  const bloom = r() < 0.16;
  const hue = 0.24 + r() * 0.17;
  const dark = new THREE.Color().setHSL(hue + 0.05, 0.62, 0.13), lit = new THREE.Color().setHSL(hue, 0.66, 0.36), tip = bloom ? hex(r() < 0.5 ? '#ff7fb0' : '#ffc94d') : new THREE.Color().setHSL(hue - 0.05, 0.75, 0.52);
  const plate = (x: number, y: number, z: number, size: number) => parts.push(paint(
    blobGeo(envQuality.cheap ? 2 : 3, Math.floor(r() * 99), 0.3, 2.6, noise3).applyMatrix4(matrix(x, y, z, size, size * 0.36, size, r() * 6)),
    (p, n) => _c.copy(dark).lerp(lit, smoothstep(-0.35, 0.5, n.y)).lerp(tip, smoothstep(0.35, 0.95, n.y) * (0.35 + 0.65 * noise3(p.x * 0.9, p.y, p.z * 0.9, 5))),
    () => 0.5));
  const span = 7.5 + radius * 1.7;
  plate(0, height + 1.5, 0, span);
  for (let i = 0; i < 4; i++) {
    const a = turn + (i / 4) * TAU + r() * 0.7;
    const out = span * (0.75 + r() * 0.3);
    const y = height * (0.72 + r() * 0.2);
    const [x, z] = [Math.cos(a) * out, Math.sin(a) * out];
    parts.push(paint(tubeGeo([V(0, y * 0.78, 0), V(x * 0.45, y * 0.93, z * 0.45), V(x, y, z)], [radius * 0.34, radius * 0.22, radius * 0.1], 6), flat('#5a3f2c')));
    plate(x, y + 0.9, z, span * (0.5 + r() * 0.18));
    // Vines hang from the bough and sway.
    for (let v = 0; v < 2; v++) {
      const k = 0.55 + r() * 0.4;
      const len = 6 + r() * 11;
      const top = V(x * k, y - 0.5, z * k);
      parts.push(paint(ribbonGeo([top, top.clone().add(V(0.4, -len * 0.5, 0.2)), top.clone().add(V(0, -len, 0))], [0.3, 0.5, 0.15], V(Math.cos(a), 0, Math.sin(a))), flat('#5d8c33'), (p) => (top.y - p.y) / len));
    }
  }
  return merge(parts);
}

/** A fern: arching fronds from one crown, about 1 m high (scaled per plant). */
function fern(seed: number): THREE.BufferGeometry {
  const r = seededRandom(seed);
  const n = 8;
  return merge(Array.from({ length: n }, (_, i) => {
    const a = (i / n) * TAU + r() * 0.5;
    const [cx, cz] = [Math.cos(a), Math.sin(a)];
    const len = 1.25 + r() * 0.5;
    const rise = 0.75 + r() * 0.45;
    const path = [0, 0.3, 0.65, 1].map((t) => V(cx * len * t, rise * Math.sin(t * 2.35) * 1.15, cz * len * t));
    return paint(ribbonGeo(path, [0.12, 0.52, 0.42, 0.03], V(-cz, 0, cx), 0.9), (p) => _c.set('#1f5a2a').lerp(hex('#8fce4a'), smoothstep(0.1, 1.5, Math.hypot(p.x, p.z))), (p) => Math.hypot(p.x, p.z) * 0.4);
  }));
}

/** Big paddle leaves on stalks. */
function paddle(seed: number): THREE.BufferGeometry {
  const r = seededRandom(seed);
  return merge(Array.from({ length: 5 }, (_, i) => {
    const a = (i / 5) * TAU + r();
    const [cx, cz] = [Math.cos(a), Math.sin(a)];
    const h = 1.5 + r() * 1.1;
    const path = [V(0, 0, 0), V(cx * 0.3, h * 0.6, cz * 0.3), V(cx * 0.75, h, cz * 0.75), V(cx * 1.35, h * 0.95, cz * 1.35), V(cx * 1.8, h * 0.62, cz * 1.8)];
    return paint(ribbonGeo(path, [0.08, 0.1, 0.85, 0.8, 0.04], V(-cz, 0, cx), 0.8), (p) => _c.set('#17603a').lerp(hex('#4fbf6a'), smoothstep(0.7, h, p.y)), (p) => p.y * 0.18);
  }));
}

/** Text on a wooden board (the park's one house rule). */
function signTexture(lines: string[]): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 256;
  const g = c.getContext('2d')!;
  const r = seededRandom(4);
  for (let i = 0; i < 4; i++) {
    g.fillStyle = ['#5b3a22', '#6a4527', '#54351f', '#64412a'][i];
    g.fillRect(0, i * 64, 1024, 62);
    g.strokeStyle = 'rgba(25,12,5,.35)';
    for (let k = 0; k < 14; k++) { g.beginPath(); const y = i * 64 + r() * 60; g.moveTo(0, y); g.bezierCurveTo(300, y + r() * 10, 700, y - r() * 10, 1024, y); g.stroke(); }
  }
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineJoin = 'round';
  lines.forEach((t, i) => {
    g.font = `900 ${i ? 78 : 92}px "Arial Black", Impact, sans-serif`;
    g.lineWidth = 16;
    g.strokeStyle = '#2a1408';
    g.fillStyle = i ? '#ffe9b8' : '#ffb52e';
    const y = 80 + i * 100;
    g.strokeText(t, 512, y, 960);
    g.fillText(t, 512, y, 960);
  });
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

export class JungleView {
  readonly group = new THREE.Group();
  private readonly ticks: ((t: number) => void)[] = [];

  constructor(track: Track) {
    const def = track.def.scenery.jungle!;
    const plan = planScenery(track);
    const outer = track.def.width / 2 + track.def.offroadWidth;
    const leaves = new ChunkBatch(110);
    // The undergrowth casts no shadows: that would draw every fern twice, for a shadow nobody can make out.
    const low = new ChunkBatch(110);
    const solid = new ChunkBatch(140);
    const bones = new ChunkBatch(200);
    const glow = new ChunkBatch(240);

    for (const g of plan.jungle) leaves.add(giantTree(g.radius, g.height, g.seed), matrix(g.x, g.y, g.z), WHITE);
    this.undergrowth(track, plan.reserved, outer, low, glow);
    this.fossil(track, def.fossil, outer, bones);
    this.gate(track, def.gate, outer, solid, bones);
    this.fences(track, solid, glow);
    this.falls(track, def.falls, solid);
    this.horizon(plan.bounds, track);
    this.flyers(plan.bounds);

    const foliage = propMaterial(0.85);
    foliage.side = THREE.DoubleSide;
    this.group.add(leaves.build(foliage, true), low.build(foliage, false), solid.build(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82 }), true), bones.build(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, emissive: '#7a5a3a', emissiveIntensity: 0.32 }), true), glow.build(new THREE.MeshBasicMaterial({ vertexColors: true }), false, false));
  }

  /** Ferns, paddle leaves, blooms and mossy boulders along both verges, thick enough that the road feels cut through them. */
  private undergrowth(track: Track, reserved: readonly { x: number; z: number; r: number }[], outer: number, leaves: ChunkBatch, glow: ChunkBatch): void {
    const r = seededRandom(77);
    const plants = [fern(1), fern(2), fern(3), paddle(4), paddle(5)];
    const rock = paint(blobGeo(2, 5, 0.32, 1.6, noise3), (_p, n) => _c.set('#5d6058').lerp(hex('#6f9a45'), smoothstep(0.1, 0.8, n.y)));
    const bud = paint(blobGeo(1, 2, 0.1, 1, noise3), () => WHITE);
    const clear = (x: number, z: number) => {
      for (let i = 0; i < track.samples.length; i += 2) if (Math.hypot(track.samples[i].x - x, track.samples[i].z - z) < outer + 0.8) return false;
      return !reserved.some((q) => q.r < 44 && Math.hypot(q.x - x, q.z - z) < q.r * 0.75);
    };
    const step = envQuality.cheap ? 5 : 2.6;
    for (let s = 0; s < track.length; s += step) {
      for (const side of [-1, 1]) {
        const lat = side * (outer + 1.2 + r() ** 1.6 * 15);
        const p = track.pointAt(s + r() * step, lat);
        const [kind, size, spin] = [r(), r(), r() * TAU];
        if (track.inGap(s) || track.inGap(s + 9) || track.inGap(s - 9) || !clear(p.x, p.z)) continue;
        const y = track.terrain.height(p.x, p.z);
        if (kind < 0.93) {
          const plant = plants[Math.floor(kind * 5.3) % 5];
          leaves.add(plant, matrix(p.x, y - 0.1, p.z, 1.1 + size * 1.3, 1.1 + size * 1.3, 1.1 + size * 1.3, spin), _c.setHSL(0.27 + r() * 0.1, 0.35, 0.72 + r() * 0.2));
        } else leaves.add(rock, matrix(p.x, y, p.z, 0.9 + size * 1.6, 0.7 + size, 1 + size * 1.4, spin), WHITE);
        if (kind > 0.86 && kind < 0.93) for (let k = 0; k < 3; k++) glow.add(bud, matrix(p.x + (r() - 0.5) * 1.6, y + 1.2 + r() * 1.1, p.z + (r() - 0.5) * 1.6, 0.2), hex(['#ff5fa8', '#ffd04a', '#6af0ff'][k]).multiplyScalar(1.5));
      }
    }
  }

  private fossil(track: Track, span: { from: number; to: number }, outer: number, out: ChunkBatch): void {
    const s0 = track.sAt(span.from);
    const s1 = track.sAt(span.to) - 13; // the skull takes the last metres
    const n = Math.round((s1 - s0) / 6.2);
    const lump = paint(blobGeo(2, 3, 0.12, 1.4, noise3), bone);
    const place = (s: number) => { const p = track.pointAt(s); return { p, m: matrix(p.x, p.y, p.z, 1, 1, 1, p.heading) }; };
    for (let i = 0; i <= n; i++) {
      const u = i / n;
      const { m, p } = place(s0 + (s1 - s0) * u);
      const top = 9 + 5 * Math.sin(Math.PI * (0.12 + 0.62 * u)); // low at the tail, deep at the chest
      // Vertebra with its fin, and a smaller disc between this one and the next.
      out.add(lump, m.clone().multiply(matrix(0, top, 0, 1.7, 1.35, 2.1)), WHITE);
      out.add(lump, m.clone().multiply(matrix(0, top + 1.7, -0.5, 0.42, 1.9 + u, 1.1, 0, -0.3)), WHITE);
      if (i < n) { const q = place(s0 + ((s1 - s0) * (i + 0.5)) / n); out.add(lump, q.m.multiply(matrix(0, top + 0.1, 0, 1.0, 0.9, 1.5)), WHITE); }
      for (const side of [-1, 1]) {
        if (i % 9 === 5 && side === 1) continue; // a few ribs are missing: light falls in
        const w = outer + 1.1;
        const foot = track.pointAt(s0 + (s1 - s0) * u, -side * w);
        const base = track.terrain.height(foot.x, foot.z) - p.y - 1.2;
        const rib = curveTube([V(side * 0.8, top + 0.2, 0), V(side * 5, top + 1.1, 0.2), V(side * (w - 2.6), top - 1.4, 0.7), V(side * (w + 0.5), top * 0.55, 1.2), V(side * (w + 0.4), 2, 1.2), V(side * (w - 0.3), base, 0.9)], [0.7, 0.85, 0.86, 0.72, 0.56, 0.4], 14, 9);
        out.add(paint(rib, bone), m, WHITE);
      }
    }
    // The skull: you leave through the open jaws. (Local z = the way you drive.)
    const { p, m } = place(track.sAt(span.to) - 7);
    const put = (g: THREE.BufferGeometry, x: number, y: number, z: number, sx: number, sy: number, sz: number, ry = 0, rx = 0, rz = 0) => out.add(g, m.clone().multiply(matrix(x, y, z, sx, sy, sz, ry, rx, rz)), WHITE);
    const w = outer + 1.6;
    put(lump, 0, 14.6, -4, 11.5, 4.8, 7);
    put(lump, 0, 12.8, 5, 9.5, 3.1, 9);
    put(lump, 0, 12.2, 12, 6.8, 2.4, 5);
    const hole = paint(blobGeo(2, 1, 0.05, 1, noise3), () => _c.set('#241a14'));
    const tooth = paint(new THREE.ConeGeometry(0.62, 3, 8), bone).deleteAttribute('uv');
    for (const side of [-1, 1]) {
      put(hole, side * 8.6, 15.4, 0.4, 2.7, 1.9, 2.7);
      put(hole, side * 3.4, 13.9, 15, 1.1, 0.8, 1.5);
      put(lump, side * 9.8, 11, -3, 2.2, 6, 3); // cheek bone down to the hinge
      const floor = track.terrain.height(p.x, p.z) - p.y;
      out.add(paint(curveTube([V(side * (w - 1.2), 8.4, -6.5), V(side * (w + 0.8), 4.4, -5.5), V(side * (w + 1.4), 1.5 + floor, -1), V(side * (w + 0.8), 1 + floor, 7), V(side * w, 1.7 + floor, 14)], [0.9, 1.5, 1.9, 1.5, 0.1], 18, 12), bone), m, WHITE);
      for (let k = 0; k < 6; k++) {
        put(tooth, side * (9.2 - 0.16 * k * k), 9.4 + 0.1 * k, 0.5 + k * 2.6, 1.7, 1.5, 1.7, 0, Math.PI);
        put(tooth, side * (w + 1.0 - 0.02 * k * k), 3.1 + floor, -0.5 + k * 2.3, 1.15, 1.1, 1.15);
      }
    }
  }

  private gate(track: Track, at: number, outer: number, out: ChunkBatch, bones: ChunkBatch): void {
    const p = track.pointAt(track.sAt(at));
    const m = matrix(p.x, p.y, p.z, 1, 1, 1, p.heading);
    const r = seededRandom(9);
    const block = paint(new THREE.BoxGeometry(1, 1, 1, 2, 2, 2), (p, n) => _c.set('#8d8468').lerp(hex('#c2b68f'), smoothstep(-0.2, 0.8, n.y)).multiplyScalar(0.86 + 0.14 * smoothstep(0.5, 0.1, Math.abs(p.y))));
    const flames: THREE.Mesh[] = [];
    const fire = new THREE.MeshBasicMaterial({ vertexColors: true });
    for (const side of [-1, 1]) {
      const x = side * (outer + 2.4);
      // Masonry: courses of two squared-off stones, each course turned a quarter so the joints never line up.
      for (let i = 0; i < 8; i++) {
        const w = 4.4 - i * 0.17;
        for (const h of [-1, 1]) {
          const turned = i % 2 === 1;
          out.add(block, m.clone().multiply(matrix(x + (turned ? 0 : (h * w) / 4), i * 1.62 + 0.8, turned ? (h * w) / 4 : 0, w / 2 - 0.08, 1.54, w, (turned ? Math.PI / 2 : 0) + (r() - 0.5) * 0.05)), _c.setScalar(0.82 + r() * 0.3));
        }
      }
      // Tusks lean over the road and almost touch.
      bones.add(paint(curveTube([V(x, 11, 0.4), V(x * 1.02, 15.5, 0.4), V(x * 0.72, 19.6, 0.4), V(x * 0.22, 20.6, 0.4)], [1.25, 1.1, 0.75, 0.04], 16, 12), bone), m, WHITE);
      out.add(paint(latheGeo([[0.5, 0], [1.9, 0.9], [2.1, 1.3], [1.7, 1.2]], 14), flat('#4a3527')), m.clone().multiply(matrix(side * (outer + 2.4), 13, -2.2, 1)), WHITE);
      for (let k = 0; k < 3; k++) {
        const flame = new THREE.Mesh(paint(new THREE.ConeGeometry(0.95 - k * 0.25, 3.4 - k * 0.8, 9, 3).translate(0, 1.5 - k * 0.25, 0), (q) => _c.set(k ? '#ffd45a' : '#ff6a1c').multiplyScalar(1.5 + k * 0.5 - q.y * 0.2)), fire);
        flame.applyMatrix4(m.clone().multiply(matrix(x, 14, -2.2 + k * 0.08, 1)));
        flames.push(flame);
        this.group.add(flame);
      }
    }
    this.ticks.push((t) => flames.forEach((f, i) => { f.scale.set(1 + 0.12 * Math.sin(t * 9 + i * 2), 1 + 0.22 * Math.sin(t * 13 + i * 1.7) + 0.1 * Math.sin(t * 23 + i), 1); f.rotation.y = t * 2 + i; }));
    const board = new THREE.Mesh(new THREE.BoxGeometry(21, 4.4, 0.5), [0, 1, 2, 3].map(() => new THREE.MeshStandardMaterial({ color: '#4a2f1c' })).concat([4, 5].map(() => new THREE.MeshStandardMaterial({ map: signTexture(['KEEP YOUR ARMS', 'INSIDE THE KART']), roughness: 0.8 }))));
    const hang = new THREE.Group();
    hang.applyMatrix4(m.clone().multiply(matrix(0, 17, 0.4)));
    board.position.y = -4.3;
    board.castShadow = true;
    for (const x of [-7.5, 7.5]) { const rope = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 3.2, 6), new THREE.MeshStandardMaterial({ color: '#c9ab72' })); rope.position.set(x, -0.8, 0); hang.add(rope); }
    hang.add(board);
    this.group.add(hang);
    this.ticks.push((t) => { hang.rotation.x = 0.035 * Math.sin(t * 1.3); });
  }

  /** Tall paddock fences. Beside the rex the wires are torn and the posts pushed over. */
  private fences(track: Track, out: ChunkBatch, glow: ChunkBatch): void {
    const post = paint(new THREE.BoxGeometry(1, 1, 1), flat('#59636b')).deleteAttribute('uv');
    const wire = paint(new THREE.CylinderGeometry(1, 1, 1, 5).rotateX(Math.PI / 2), flat('#aab4b8')).deleteAttribute('uv');
    const lamp = paint(blobGeo(1, 1, 0, 1, noise3), () => WHITE);
    const run = (s0: number, s1: number, lat: number, hole?: number) => {
      const n = Math.round((s1 - s0) / 6.5);
      for (let i = 0; i <= n; i++) {
        const s = s0 + ((s1 - s0) * i) / n;
        const p = track.pointAt(s, lat);
        const y = track.terrain.height(p.x, p.z);
        const torn = hole !== undefined && Math.abs(track.deltaS(hole, s)) < 11;
        const side = Math.sign(lat);
        // (heading + a lean over the road; torn posts have been pushed flat towards it)
        const m = matrix(p.x, y, p.z, 1, 1, 1, p.heading, 0, side * (torn ? 0.95 + 0.25 * Math.sin(i * 5) : 0.1));
        out.add(post, m.clone().multiply(matrix(0, 3.6, 0, 0.42, 7.8, 0.42)), WHITE);
        if (i % 2 === 0) glow.add(lamp, m.clone().multiply(matrix(0, 7.7, 0, 0.36)), hex(torn ? '#ff3b20' : '#ffae2b').multiplyScalar(2));
        if (i === n || torn || (hole !== undefined && Math.abs(track.deltaS(hole, s + 6.5)) < 11)) continue;
        const q = track.pointAt(s0 + ((s1 - s0) * (i + 1)) / n, lat);
        const y2 = track.terrain.height(q.x, q.z);
        for (let k = 1; k <= 6; k++) {
          const a = V(p.x, y + k * 1.18, p.z);
          const d = V(q.x, y2 + k * 1.18, q.z).sub(a);
          out.add(wire, new THREE.Matrix4().compose(a.addScaledVector(d, 0.5), new THREE.Quaternion().setFromUnitVectors(V(0, 0, 1), d.clone().normalize()), V(0.045, 0.045, d.length())), WHITE);
        }
      }
    };
    const outer = track.def.width / 2 + track.def.offroadWidth + 1.4;
    for (const h of track.def.hazards ?? []) {
      if (h.kind !== 'rex' && h.kind !== 'longneck') continue;
      const s = track.sAt(h.at);
      if (h.kind === 'rex') run(s - 28, s + 24, (h.side ?? 1) * outer, s);
      if (h.kind === 'longneck' && h.mode === 'straddle') for (const side of [-1, 1]) run(s - 38, s + 34, side * outer);
    }
  }

  /** The ravine: a rock face beside the gap with a waterfall pouring down it. */
  private falls(track: Track, at: number, out: ChunkBatch): void {
    const s = track.sAt(at);
    const p = track.pointAt(s, 40);
    const c = track.pointAt(s - 46, 0); // it faces the racers coming up the ridge
    const yaw = Math.atan2(c.x - p.x, c.z - p.z); // local +z looks at the road
    const m = matrix(p.x, track.pointAt(s).y, p.z, 1, 1, 1, yaw);
    const cliff = (x: number, y: number, z: number, w: number, h: number, d: number, seed: number) => out.add(paint(blobGeo(5, seed, 0.42, 2.2, noise3).applyMatrix4(matrix(0, 0, 0, w, h, d)), (q, n) => {
      const strata = 0.78 + 0.3 * noise3(q.x * 0.12, q.y * 0.55, q.z * 0.12, 8);
      return _c.set('#6d6250').multiplyScalar(strata).lerp(hex('#4f8f3c'), smoothstep(0.35, 0.75, n.y));
    }), m.clone().multiply(matrix(x, y, z)), WHITE);
    cliff(-15, -4, -5, 13, 33, 12, 3);
    cliff(16, -6, -6, 14, 29, 12, 6);
    cliff(0, -8, -13, 16, 28, 9, 9);
    // Water: streaks scrolling down two layers of a curved sheet.
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 256;
    const g = canvas.getContext('2d')!;
    g.fillStyle = '#8fd6e6';
    g.fillRect(0, 0, 128, 256);
    const r = seededRandom(31);
    for (let i = 0; i < 150; i++) {
      const [x, y, h] = [r() * 128, r() * 256, 30 + r() * 110];
      for (const o of [0, -256]) {
        const grad = g.createLinearGradient(0, y + o, 0, y + o + h);
        const tone = r() < 0.6 ? '255,255,255' : '70,170,196';
        grad.addColorStop(0, `rgba(${tone},0)`);
        grad.addColorStop(0.5, `rgba(${tone},.75)`);
        grad.addColorStop(1, `rgba(${tone},0)`);
        g.fillStyle = grad;
        g.fillRect(x, y + o, 1 + r() * 5, h);
      }
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(2, 2);
    const sheet = new THREE.PlaneGeometry(13, 62, 14, 20);
    const pos = sheet.getAttribute('position');
    for (let i = 0; i < pos.count; i++) pos.setZ(i, 2.4 * Math.cos(pos.getX(i) * 0.22) + 5 * (1 - smoothstep(18, 31, pos.getY(i))) + 0.6 * noise3(pos.getX(i), pos.getY(i) * 0.1, 0, 2));
    sheet.computeVertexNormals();
    const water = new THREE.Mesh(sheet, new THREE.MeshStandardMaterial({ map: tex, roughness: 0.25, emissive: '#9fdcea', emissiveIntensity: 0.18 }));
    water.applyMatrix4(m.clone().multiply(matrix(0, -10, -3)));
    this.group.add(water);
    // Spray drifting up out of the gorge.
    const mist = new THREE.InstancedMesh(blobGeo(2, 1, 0.12, 1.2, noise3), new THREE.MeshLambertMaterial({ color: '#f4fdff', transparent: true, opacity: 0.1, depthWrite: false }), 14);
    mist.frustumCulled = false;
    this.group.add(mist);
    const mm = new THREE.Matrix4();
    this.ticks.push((t) => {
      tex.offset.y = (t * 0.85) % 1;
      for (let i = 0; i < 14; i++) {
        const u = (t * 0.09 + i / 14) % 1;
        const size = 3 + 7 * u;
        mist.setMatrixAt(i, mm.copy(m).multiply(matrix(9 * Math.sin(i * 2.4) * (0.5 + u), -26 + 30 * u, 8 + 5 * Math.cos(i * 1.9) + 6 * u, size * Math.sin(Math.PI * u))));
      }
      mist.instanceMatrix.needsUpdate = true;
    });
  }

  /** Green karst towers in the mist and one big smoking volcano. */
  private horizon(b: { cx: number; cz: number; radius: number }, track: Track): void {
    const haze = hex(track.def.theme.horizon);
    const parts: THREE.BufferGeometry[] = [];
    const r = seededRandom(12);
    // One merged mesh, so all of it is drawn in EVERY view: keep the towers coarse, the mist hides it.
    for (let i = 0; i < 34; i++) {
      const a = (i / 34) * TAU + r() * 0.15;
      const far = i % 2;
      const d = b.radius + 120 + far * 150 + r() * 70;
      const [w, h] = [26 + r() * 30, 60 + r() * 80 + far * 45];
      if (Math.cos(a) > 0.86) continue; // leave the view of the volcano open
      parts.push(paint(blobGeo(3, i, 0.34, 1.9, noise3).applyMatrix4(matrix(b.cx + Math.cos(a) * d, h * 0.25, b.cz + Math.sin(a) * d, w, h, w, r() * 6)), (p, n) =>
        _c.set('#557a52').lerp(hex('#3f8a45'), smoothstep(-0.1, 0.6, n.y)).lerp(hex('#b7a27c'), smoothstep(0.35, 0.05, Math.abs(n.y)) * 0.35).lerp(haze, Math.min(0.92, 0.42 + far * 0.24 + 0.35 * smoothstep(70, -10, p.y)))));
    }
    // The volcano stands in view of the start straight.
    const vx = b.cx + b.radius + 420;
    const vz = b.cz + 160;
    parts.push(paint(latheGeo([[330, -20], [215, 60], [120, 150], [62, 226], [46, 240], [34, 224]], 40, (a, t) => 1 + 0.12 * Math.sin(a * 9 + t * 5) * (1 - t) + 0.05 * Math.sin(a * 23)).translate(vx, 0, vz), (p, n) => {
      const lava = smoothstep(0.88, 0.97, Math.sin(Math.atan2(p.z - vz, p.x - vx) * 5 + p.y * 0.03)) * smoothstep(70, 210, p.y);
      return _c.set('#5d4a52').multiplyScalar(0.8 + 0.3 * n.y).lerp(hex('#4b7d4a'), smoothstep(130, 20, p.y)).lerp(haze, 0.42).lerp(hex('#ff7a2a').multiplyScalar(1.6), Math.max(lava * 0.8, p.y > 222 && Math.hypot(p.x - vx, p.z - vz) < 48 ? 0.9 : 0));
    }));
    const far = new THREE.Mesh(merge(parts), new THREE.MeshBasicMaterial({ vertexColors: true, fog: false }));
    far.frustumCulled = false;
    this.group.add(far);
    const smoke = new THREE.InstancedMesh(blobGeo(3, 4, 0.3, 1.8, noise3), new THREE.MeshLambertMaterial({ color: '#d8cfd0', fog: false, emissive: '#5a4a4c' }), 12);
    smoke.frustumCulled = false;
    this.group.add(smoke);
    const m = new THREE.Matrix4();
    this.ticks.push((t) => {
      for (let i = 0; i < 12; i++) {
        const u = (t * 0.022 + i / 12) % 1;
        const size = (22 + 74 * u) * Math.min(1, u * 9) * Math.min(1, (1 - u) * 4);
        smoke.setMatrixAt(i, m.makeScale(size, size * 0.75, size).setPosition(vx + 150 * u * u + 10 * Math.sin(i * 3), 240 + 190 * u, vz + 14 * Math.sin(i * 5) + 60 * u));
      }
      smoke.instanceMatrix.needsUpdate = true;
    });
  }

  /** Flying reptiles: gliding circles with a few lazy wing beats. */
  private flyers(b: { cx: number; cz: number }): void {
    const skin = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
    const body = merge([
      paint(blobGeo(2, 1, 0, 1, noise3).applyMatrix4(matrix(0, 0, 0, 0.55, 0.5, 1.7)), flat('#c9694a')),
      paint(tubeGeo([V(0, 0.1, 1.3), V(0, 0.6, 2.2), V(0, 0.55, 2.8)], [0.35, 0.26, 0.3], 6), flat('#c9694a')),
      paint(tubeGeo([V(0, 0.6, 2.6), V(0, 0.45, 4.6)], [0.3, 0.02], 5), flat('#ffcf6a')), paint(tubeGeo([V(0, 0.75, 2.7), V(0, 1.7, 1.3)], [0.22, 0.02], 5), flat('#ff8f3c')),
    ]);
    // One wing, hinged at the shoulder: leading edge bone and a scalloped membrane.
    const outline = [[0, 1.2], [2.6, 1.9], [7.4, 0.4], [5, -0.5], [3, -0.9], [1.4, -1.5], [0, -1.3]];
    const shape = new THREE.Shape(outline.map(([x, y]) => new THREE.Vector2(x, y)));
    const wing = paint(new THREE.ShapeGeometry(shape).rotateX(Math.PI / 2), (p) => _c.set('#e08a55').lerp(hex('#8a3f4a'), smoothstep(1, 7, p.x))).deleteAttribute('uv');
    for (let i = 0; i < 5; i++) {
      const bird = new THREE.Group();
      const wings = [1, -1].map((s) => { const w = new THREE.Mesh(wing, skin); w.scale.x = s; bird.add(w); return w; });
      bird.add(new THREE.Mesh(body, skin));
      bird.scale.setScalar(1.7 + (i % 3) * 0.4);
      this.group.add(bird);
      const [rad, h, w, dir] = [70 + i * 34, 58 + (i % 3) * 13, 0.16 - i * 0.012, i % 2 ? 1 : -1];
      this.ticks.push((t) => {
        const a = dir * w * t + i * 2.1;
        bird.position.set(b.cx + Math.cos(a) * rad + (i - 2) * 26, h + 5 * Math.sin(t * 0.4 + i), b.cz + Math.sin(a) * rad * 0.8);
        bird.rotation.set(0, -a + (dir > 0 ? 0 : Math.PI), dir * 0.28, 'YXZ');
        const beat = Math.max(0, Math.sin(t * 0.7 + i * 2)); // flap for a while, then glide
        wings.forEach((g, k) => { g.rotation.z = (k ? -1 : 1) * (0.12 + beat * 0.55 * Math.sin(t * 7 + i)); });
      });
    }
  }

  update(time: number): void {
    for (const tick of this.ticks) tick(time);
  }
}
