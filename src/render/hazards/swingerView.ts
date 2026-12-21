/**
 * Draws the "swingers": the crate, log, bumblebee, snail and star that sweep across five of the tracks. The rules live in
 * sim/hazards/swinger.ts; this file only dresses up the position it is given.
 *
 * Each look is modelled once around the origin, facing +z, and then moved as a whole: that is one mesh (one draw call)
 * plus, where something flaps or hangs, a second one.
 */
import * as THREE from 'three';
import { ROPE, Swinger } from '../../sim/hazards/swinger';
import type { Hazard } from '../../sim/hazards/types';
import { blobGeo, latheGeo, matrix, merge, paint, tubeGeo } from '../env/geo';
import { noise3, smoothstep } from '../env/noise';

const _c = new THREE.Color();
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
/** One flat colour for paint(). */
const flat = (color: string) => { const c = new THREE.Color(color); return () => c; };
/** Every part must have the same attributes to be merged: these models use vertex colours, never textures. */
const part = (g: THREE.BufferGeometry, color: Parameters<typeof paint>[1], m?: THREE.Matrix4) => {
  g.deleteAttribute('uv');
  if (m) g.applyMatrix4(m);
  const flatGeo = g.index ? g.toNonIndexed() : g;
  return paint(flatGeo, color);
};
const ball = (r: number, w = 18, h = 12) => new THREE.SphereGeometry(r, w, h);
/** A cartoon eye looking forward: white, iris, glint. */
function eye(x: number, y: number, z: number, r: number, yaw = 0): THREE.BufferGeometry[] {
  const at = (d: number, up: number, size: number) => matrix(x + Math.sin(yaw) * d, y + up, z + Math.cos(yaw) * d, size);
  return [part(ball(1), flat('#ffffff'), at(0, 0, r)), part(ball(1), flat('#1c1420'), at(r * 0.48, 0, r * 0.66)), part(ball(1, 8, 6), flat('#ffffff'), at(r * 1.02, r * 0.3, r * 0.17))];
}

function beeBody(): THREE.BufferGeometry {
  const parts = [
    // Fuzzy striped abdomen, tapering to the sting.
    part(blobGeo(4, 3, 0.05, 3, noise3), (p) => _c.set(Math.sin(p.z * 6.4 + 0.9) > 0 ? '#ffc61a' : '#2b1d16').lerp(new THREE.Color('#fff0b8'), smoothstep(0.2, 1, p.y) * 0.25), matrix(0, 0, -0.45, 1.25, 1.15, 1.45)),
    part(blobGeo(3, 5, 0.1, 4, noise3), flat('#ffdf70'), matrix(0, 0.12, 0.72, 0.98)), // furry collar
    part(ball(0.78), flat('#38251b'), matrix(0, 0.12, 1.32, 1)),
    part(new THREE.ConeGeometry(0.13, 0.55, 8), flat('#2b1d16'), matrix(0, -0.1, -2.05, 1, 1, 1, 0, -Math.PI / 2)),
    ...eye(-0.4, 0.3, 1.86, 0.33, -0.25), ...eye(0.4, 0.3, 1.86, 0.33, 0.25),
    part(ball(0.13), flat('#ff8f8f'), matrix(-0.62, -0.1, 1.84, 1)), part(ball(0.13), flat('#ff8f8f'), matrix(0.62, -0.1, 1.84, 1)),
  ];
  for (const s of [-1, 1]) {
    parts.push(part(tubeGeo([V(s * 0.25, 0.8, 1.5), V(s * 0.42, 1.35, 1.75), V(s * 0.62, 1.55, 2.1)], [0.06, 0.05, 0.04], 6), flat('#2b1d16')));
    parts.push(part(ball(0.13, 10, 8), flat('#2b1d16'), matrix(s * 0.62, 1.55, 2.1, 1)));
    for (const z of [0.7, 0.2, -0.4]) parts.push(part(tubeGeo([V(s * 0.6, -0.7, z), V(s * 0.95, -1.15, z), V(s * 0.85, -1.5, z + 0.1)], [0.09, 0.08, 0.11], 6), flat('#2b1d16')));
  }
  return merge(parts);
}

/** A pair of wings lying flat, hinged on the body's middle line: the view flaps them by turning each half. */
function wing(side: number): THREE.BufferGeometry {
  return merge([
    part(ball(1, 16, 8), flat('#eaf8ff'), matrix(side * 1.35, 0, 0.15, 1.3, 0.05, 0.62, side * 0.25)),
    part(ball(1, 16, 8), flat('#d2ecff'), matrix(side * 0.95, -0.02, -0.65, 0.85, 0.05, 0.46, side * -0.35)),
  ]);
}

function snailBody(): THREE.BufferGeometry {
  const skin = (p: THREE.Vector3) => _c.set('#e7b98a').lerp(new THREE.Color('#fbe6c4'), smoothstep(0.7, 0, p.y));
  const parts = [part(tubeGeo([V(0, 0.12, -2.7), V(0, 0.3, -1.6), V(0, 0.42, 0), V(0, 0.55, 1.4), V(0, 1.15, 2.1), V(0, 1.75, 2.4)], [0.12, 0.62, 0.9, 0.78, 0.6, 0.55], 16), skin), part(ball(0.62), skin, matrix(0, 1.85, 2.5, 1))];
  // The shell: a tube that winds round and round, getting thinner towards the middle.
  const path: THREE.Vector3[] = [];
  const radii: number[] = [];
  for (let i = 0; i <= 64; i++) {
    const u = i / 64;
    const a = -0.9 - u * Math.PI * 4.6;
    const r = 1.32 * Math.pow(1 - u, 0.85);
    path.push(V(0.5 * u, 1.95 + r * Math.sin(a), -0.35 + r * Math.cos(a)));
    radii.push(0.95 * Math.pow(1 - u, 0.75) + 0.08);
  }
  const stripes = ['#ff6f61', '#ffd166'].map((c) => new THREE.Color(c));
  for (const side of [1, -1]) parts.push(part(tubeGeo(path.map((p) => V(p.x * side, p.y, p.z)), radii, 14), (p) => _c.copy(stripes[Math.sin(Math.atan2(p.y - 1.95, p.z + 0.35) * 7) > 0 ? 0 : 1]).multiplyScalar(0.75 + 0.35 * smoothstep(0.8, 3.4, p.y))));
  for (const s of [-1, 1]) {
    parts.push(part(tubeGeo([V(s * 0.25, 2.2, 2.55), V(s * 0.42, 2.85, 2.8), V(s * 0.5, 3.15, 2.95)], [0.13, 0.1, 0.1], 8), skin));
    parts.push(...eye(s * 0.5, 3.3, 3.0, 0.3));
  }
  return merge(parts);
}

/** A plump five-pointed star with a face. */
function starBody(): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  for (let i = 0; i <= 60; i++) {
    const a = (i / 60) * Math.PI * 2 + Math.PI / 2;
    const r = 1.32 + 0.44 * Math.cos(5 * (a - Math.PI / 2)) + 0.07 * Math.cos(10 * (a - Math.PI / 2));
    if (i === 0) shape.moveTo(Math.cos(a) * r, Math.sin(a) * r); else shape.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  const g = new THREE.ExtrudeGeometry(shape, { depth: 0.3, bevelEnabled: true, bevelSize: 0.3, bevelThickness: 0.38, bevelSegments: 5, curveSegments: 1 }).translate(0, 0, -0.15);
  return merge([part(g, (p) => _c.set('#ff9a00').lerp(new THREE.Color('#ffe14a'), smoothstep(1.7, 0.3, Math.hypot(p.x, p.y)))), ...eye(-0.36, 0.12, 0.52, 0.25), ...eye(0.36, 0.12, 0.52, 0.25)]);
}

function crateBody(): THREE.BufferGeometry {
  const parts = [part(new THREE.BoxGeometry(2.9, 2.6, 4.4), (p) => _c.set('#ff7a2e').multiplyScalar(0.82 + 0.1 * p.y))];
  // Corrugated walls: thin ribs all round, then a darker steel frame along the edges.
  for (let z = -1.8; z <= 1.81; z += 0.45) for (const s of [-1, 1]) parts.push(part(new THREE.BoxGeometry(0.1, 2.2, 0.2), flat('#ff9350'), matrix(s * 1.48, 0, z, 1)));
  for (let x = -1.1; x <= 1.11; x += 0.44) for (const s of [-1, 1]) parts.push(part(new THREE.BoxGeometry(0.2, 2.2, 0.1), flat('#ff9350'), matrix(x, 0, s * 2.23, 1)));
  for (const y of [-1.25, 1.25]) {
    for (const s of [-1, 1]) {
      parts.push(part(new THREE.BoxGeometry(0.24, 0.24, 4.7), flat('#7c2f12'), matrix(s * 1.47, y, 0, 1)));
      parts.push(part(new THREE.BoxGeometry(3.1, 0.24, 0.24), flat('#7c2f12'), matrix(0, y, s * 2.23, 1)));
    }
  }
  for (const x of [-1.47, 1.47]) for (const z of [-2.23, 2.23]) parts.push(part(new THREE.BoxGeometry(0.26, 2.7, 0.26), flat('#7c2f12'), matrix(x, 0, z, 1)));
  return merge(parts);
}

function logBody(): THREE.BufferGeometry {
  const parts = [part(latheGeo([[0.01, -2.4], [1.12, -2.4], [1.25, -2.2], [1.18, 0], [1.25, 2.2], [1.12, 2.4], [0.01, 2.4]], 28, (a) => 1 + 0.045 * Math.sin(a * 9) + 0.03 * Math.sin(a * 17)), (p, n) => {
    // The cut ends show year rings, the sides show bark.
    const r = Math.hypot(p.x, p.z);
    if (Math.abs(n.y) > 0.7) return _c.set(Math.sin(r * 22) > 0 ? '#e8bd82' : '#c98f52');
    return _c.set('#7a4a2b').lerp(new THREE.Color('#4c2c1a'), 0.5 + 0.5 * noise3(p.x * 4, p.y * 0.8, p.z * 4, 2));
  }, matrix(0, 0, 0, 1, 1, 1, 0, Math.PI / 2))];
  for (const z of [-1.5, 1.5]) parts.push(part(new THREE.TorusGeometry(1.26, 0.12, 8, 28), flat('#e3c07a'), matrix(0, 0, z, 1)));
  return merge(parts);
}

/** The frame a crate or log hangs from: two legs beside the road and a beam across, high above it. */
function frame(h: Swinger, half: number): THREE.BufferGeometry {
  const top = ROPE + 2.6;
  const parts: THREE.BufferGeometry[] = [];
  if (h.skin === 'crate') {
    const yellow = (p: THREE.Vector3) => _c.set(p.y < 3 && Math.sin((p.y + p.x) * 4) > 0 ? '#22242a' : '#ffc02e');
    for (const s of [-1, 1]) {
      for (const z of [-1.6, 1.6]) parts.push(part(new THREE.BoxGeometry(0.6, top, 0.6, 1, 24, 1), yellow, matrix(s * half, top / 2, z, 1)));
      for (const y of [4.5, 9, 13.5]) parts.push(part(new THREE.BoxGeometry(0.35, 0.35, 3.2), flat('#d99a12'), matrix(s * half, y, 0, 1)));
    }
    for (const z of [-1.6, 1.6]) parts.push(part(new THREE.BoxGeometry(half * 2 + 3, 0.9, 0.5), flat('#ffc02e'), matrix(0, top, z, 1)));
    parts.push(part(new THREE.BoxGeometry(2.6, 1.3, 4.2), flat('#3a4150'), matrix(0, top - 0.2, 0, 1)));
  } else {
    const bark = (p: THREE.Vector3) => _c.set('#6b4128').lerp(new THREE.Color('#a06a3e'), 0.5 + 0.5 * noise3(p.x * 0.8, p.y * 1.4, p.z * 0.8, 6));
    for (const s of [-1, 1]) {
      parts.push(part(tubeGeo([V(s * (half + 0.9), -1, 0), V(s * (half + 0.2), top * 0.4, 0.2), V(s * half, top * 0.8, 0), V(s * (half - 0.4), top + 1.6, 0)], [1.15, 0.85, 0.75, 0.5], 12), bark));
      parts.push(part(tubeGeo([V(s * half, top * 0.72, 0), V(s * (half - 3.2), top, 0)], [0.32, 0.26], 8), bark)); // brace
      parts.push(part(blobGeo(3, 4 + s, 0.3, 1.4, noise3), (p) => _c.set('#e0701f').lerp(new THREE.Color('#ffb63a'), smoothstep(-1, 2, p.y - top)), matrix(s * (half + 0.2), top + 2.6, 0, 3, 2, 3)));
    }
    parts.push(part(tubeGeo([V(-half - 1.4, top - 0.3, 0), V(0, top + 0.5, 0), V(half + 1.4, top - 0.3, 0)], [0.55, 0.62, 0.55], 12), bark));
  }
  return merge(parts);
}

const BODIES: Record<Swinger['skin'], () => THREE.BufferGeometry> = { bee: beeBody, snail: snailBody, star: starBody, crate: crateBody, log: logBody };

interface Item { h: Swinger; mesh: THREE.Mesh; wings?: THREE.Mesh[]; ropes?: THREE.Mesh[]; root: THREE.Group; yaw: number }

export class SwingerView {
  private readonly group = new THREE.Group();
  private readonly items: Item[];

  constructor(private readonly scene: THREE.Scene, hazards: Hazard[]) {
    const list = hazards as Swinger[];
    const { skin } = list[0]; // a track uses one look
    const geo = BODIES[skin]();
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: skin === 'snail' ? 0.35 : 0.65 });
    if (skin === 'star') { mat.emissive.set('#ff7a00'); mat.emissiveIntensity = 0.35; mat.roughness = 0.25; }
    const wingGeo = skin === 'bee' ? [wing(-1), wing(1)] : [];
    const wingMat = new THREE.MeshStandardMaterial({ vertexColors: true, transparent: true, opacity: 0.6, roughness: 0.2, depthWrite: false });
    const ropeMat = new THREE.MeshStandardMaterial({ color: skin === 'crate' ? '#2b2f38' : '#e3c07a', roughness: 0.8 });
    // A rope one metre long hanging down from its own origin: stretched to length every frame.
    const ropeGeo = new THREE.CylinderGeometry(0.09, 0.09, 1, 6).translate(0, -0.5, 0);
    this.items = list.map((h) => {
      const root = new THREE.Group();
      const mesh = new THREE.Mesh(geo, mat);
      mesh.castShadow = true;
      root.add(mesh);
      this.group.add(root);
      const item: Item = { h, mesh, root, yaw: 0 };
      if (skin === 'bee') { item.wings = wingGeo.map((g) => new THREE.Mesh(g, wingMat)); for (const w of item.wings) { w.position.set(0, 1.0, 0.45); mesh.add(w); } }
      if (h.hangs) {
        const a = h.anchor;
        const stand = new THREE.Mesh(frame(h, h.span + 6.5), mat);
        stand.castShadow = true;
        stand.position.set(a.x, a.y, a.z);
        stand.rotation.y = Math.atan2(a.tx, a.tz);
        this.group.add(stand);
        item.ropes = [-1.5, 1.5].map(() => { const r = new THREE.Mesh(ropeGeo, ropeMat); this.group.add(r); return r; });
      }
      return item;
    });
    scene.add(this.group);
    this.update(0);
  }

  update(time: number): void {
    for (const item of this.items) {
      const { h, root, mesh } = item;
      const p = h.pose(time);
      const a = h.anchor;
      const x = Number(p.x), y = Number(p.y), z = Number(p.z), lat = Number(p.lat);
      root.position.set(x, y, z);
      const along = Math.atan2(a.tx, a.tz);
      const right = Math.atan2(a.rx, a.rz);
      if (item.ropes) {
        // Pendulum: the load leans with its ropes, which meet the beam straight above the road.
        const lean = Math.asin(lat / ROPE);
        root.rotation.set(0, along, 0);
        mesh.rotation.z = lean * Math.sign(Math.sin(right - along)); // (+z turn = towards local -x..+x, whichever side is the road's right)
        const topY = a.y + ROPE + 2.2;
        item.ropes.forEach((r, i) => {
          const dz = i ? 1.5 : -1.5;
          r.position.set(a.x + a.tx * dz, topY, a.z + a.tz * dz);
          const dy = topY - (y + 1.2);
          r.scale.y = Math.hypot(lat, dy);
          // Turn "straight down" towards the load.
          r.quaternion.setFromUnitVectors(DOWN, _dir.set(a.rx * lat, -dy, a.rz * lat).normalize());
        });
        continue;
      }
      // The creatures face where they are going and swing through "looking at you" as they turn round.
      const pace = Number(p.speed) / ((h.span * Math.PI * 2) / h.period);
      const face = Math.max(-1, Math.min(1, pace / 0.45));
      root.rotation.y = right + (Math.PI * (1 - face)) / 2;
      if (item.wings) {
        root.position.y += 0.22 * Math.sin(time * 3.1 + h.id);
        mesh.rotation.x = 0.1 * Math.abs(face);
        item.wings.forEach((w, i) => { w.rotation.z = (i ? 1 : -1) * (0.25 + 0.55 * Math.sin(time * 47)); });
      } else if (h.skin === 'snail') {
        // It creeps: a slow stretch and squeeze along its length.
        const k = 0.07 * Math.sin(time * 3.4) * Math.abs(pace);
        mesh.scale.set(1 - k * 0.4, 1 - k * 0.6, 1 + k);
      } else {
        // The star always shows you its face, rolling like a wheel along its path.
        root.rotation.y = along + Math.PI;
        mesh.rotation.z = 0.35 * Math.sin(time * 2.4 + h.id) - lat * 0.09; // rocking, so its face stays readable
        mesh.scale.setScalar(1 + 0.05 * Math.sin(time * 5));
      }
    }
  }

  dispose(): void {
    this.scene.remove(this.group);
    this.group.traverse((o) => { if (o instanceof THREE.Mesh) { o.geometry.dispose(); (o.material as THREE.Material).dispose(); } });
  }
}

const DOWN = new THREE.Vector3(0, -1, 0);
const _dir = new THREE.Vector3();
