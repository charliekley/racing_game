import * as THREE from 'three';
import type { Track } from '../../sim/track';
import type { Batches } from './structures';
import { matrix } from './geo';
import { flagGeo } from './parts';

/** Scenic beats on the original circuits. Anchors are control point indices,
 * so artists can move a bend without having to reposition a whole set. */
const SECTORS: Record<string, { at: number[]; paint: string; trim: string }> = {
  'Ember Peaks': { at: [4.4, 17.5, 34], paint: '#5c3056', trim: '#ff692b' },
  'Dockside Loop': { at: [10, 34, 68], paint: '#174870', trim: '#ffac26' },
  'Cloud Garden': { at: [10, 35.5, 77], paint: '#31a4be', trim: '#ffe066' },
  'Switchback Summit': { at: [7, 37, 52, 100], paint: '#224485', trim: '#ff4854' },
};

export function addCourseGates(track: Track, batches: Batches): void {
  const sector = SECTORS[track.def.name];
  if (!sector) return;
  const { paint, trim } = sector;
  const white = '#fff7df';
  const box = new THREE.BoxGeometry();
  const ball = new THREE.SphereGeometry(1, 14, 10);
  const gem = new THREE.OctahedronGeometry(1);
  // ChunkBatch expects indexed geometry.
  gem.setIndex(Array.from({ length: gem.attributes.position.count }, (_, i) => i));
  const hoop = new THREE.TorusGeometry(1, 0.12, 8, 36);
  for (const at of sector.at) {
    const s = track.sAt(at);
    if (track.inGap(s)) continue;
    const p = track.pointAt(s);
    const base = matrix(p.x, p.y, p.z, 1, 1, 1, p.heading);
    const stamp = (g: THREE.BufferGeometry, color: string, x: number, y: number, z: number,
      w: number, h: number, d: number, roll = 0, lit = false) => {
      const transform = base.clone().multiply(matrix(x, y, z, w, h, d, 0, 0, roll));
      (lit ? batches.glow : batches.solid).add(g, transform, new THREE.Color(color));
    };
    // Keep all solid uprights outside the shoulders. Cantilevers reach
    // inward overhead so racers can take the entire road underneath.
    const span = track.def.width / 2 + track.def.offroadWidth + 0.9;
    for (const side of [-1, 1]) {
      const x = side * span;
      stamp(box, paint, x, 1, 0, 1.35, 15, 1.55);
      stamp(box, trim, x, 5, -0.8, 0.44, 6, 0.15, 0, true);
      stamp(box, white, x - side * 2.1, 6.9, 0, 0.54, 5.8, 0.7, side * 0.85);
      for (let i = 0; i < 3; i++) stamp(box, white, x, 1 + i * 0.85, 0, 1.48, 0.36, 1.66);
      stamp(box, trim, x, 9, 0, 1.7, 1.5, 1.9);
      const flag = flagGeo(3, 1.6, new THREE.Color(trim), true);
      batches.cloth.add(flag, base.clone().multiply(matrix(x, 11, 0, 1, 1, 1, side < 0 ? Math.PI : 0)), new THREE.Color(1, 1, 1));
      flag.dispose();
      stamp(box, white, x, 10, 0, 0.12, 2.6, 0.12);
    }
    stamp(box, paint, 0, 8.65, 0, span * 2, 1.15, 1.18);
    stamp(box, trim, 0, 8.17, -0.61, span * 2, 0.12, 0.08, 0, true);
    for (let i = 0; i < 2; i++) for (const side of [-1, 1]) {
      for (const dy of [-1, 1]) {
        stamp(box, white, side * (3.7 + i * 1.12), 8.75 + dy * 0.18, -0.62,
          0.78, 0.22, 0.1, side * dy * 0.58, true);
      }
    }
    switch (track.def.name) {
      case 'Ember Peaks':
        // Obsidian teeth around a molten core.
        for (let i = -3; i <= 3; i++) {
          stamp(gem, '#452b44', i * 1.06, 9.45, 0, 1.65, 3.9 - Math.abs(i) * 0.76, 1.35, -i * 0.13);
        }
        stamp(gem, trim, 0, 10, -1.22, 1.84, 2.65, 0.62, 0, true);
        stamp(gem, '#ffdb54', 0, 9.6, -1.76, 0.94, 1.62, 0.4, 0, true);
        break;
      case 'Dockside Loop':
        // Oversized striped life ring on a harbour truss.
        stamp(hoop, '#ff5424', 0, 10, -1, 2.1, 2.1, 3);
        for (let j = 0; j < 4; j++) {
          const a = (j + 0.5) * Math.PI / 2;
          stamp(box, white, Math.cos(a) * 2.1, 10 + Math.sin(a) * 2.1, -1, 0.62, 0.88, 0.82, a);
        }
        for (const side of [-1, 1]) for (let j = 0; j < 6; j++) {
          stamp(box, trim, side * (3 + j * 1.8), 9.75, 0, 0.22, 2.28, 0.45, j % 2 ? -0.9 : 0.9);
        }
        stamp(box, trim, 0, 10.44, 0, 26, 0.24, 0.5);
        break;
      case 'Cloud Garden':
        // A sun rising through banks of scalloped cloud.
        stamp(ball, '#ffbe35', 0, 10.1, -0.1, 2.6, 2.6, 1, 0, true);
        for (let j = -4; j <= 4; j++) {
          const a = j * Math.PI / 8;
          stamp(gem, trim, 3.45 * Math.sin(a), 10.1 + 3.45 * Math.cos(a), 0, 0.28, 0.75, 0.28, -a);
        }
        for (let j = -5; j <= 5; j++) {
          stamp(ball, white, j * 1.6, 9.55, -1, 1.8, 0.75 + 0.74 * Math.sin(j * 2) ** 2, 1.25);
        }
        break;
      case 'Switchback Summit':
        // Crossed slalom skis and a snow crystal.
        for (const side of [-1, 1]) {
          stamp(box, trim, side * 3.2, 10.1, 0, 0.56, 6.3, 0.46, -side * 0.63);
          stamp(ball, trim, side * 5, 12.6, 0, 0.31, 0.54, 0.25, -side * 0.63);
        }
        for (let i = 0; i < 6; i++) {
          const a = i * Math.PI / 3;
          stamp(box, white, Math.sin(a), 10 + Math.cos(a), -1, 0.26, 2, 0.37, -a);
          stamp(gem, '#7be8ff', 2 * Math.sin(a), 10 + 2 * Math.cos(a), -1, 0.43, 0.65, 0.35, -a, true);
        }
        break;
    }
  }
  for (const geo of [box, ball, gem, hoop]) geo.dispose();
}

/** Mark the outside of the tightest bends. Heading increases towards local
 * +X, while the track's lateral axis points along local -X. */
export function addApexBoards(track: Track, batches: Batches) {
  const sector = SECTORS[track.def.name];
  if (!sector && track.def.name !== 'Midnight Midway' && !track.def.scenery.jungle) return;
  const marked: number[] = [];
  const box = new THREE.BoxGeometry();
  const bends = track.samples.filter(p => Math.abs(p.curvature) > 1/43)
    .sort((a,b) => Math.abs(b.curvature) - Math.abs(a.curvature));
  for (const apex of bends) {
    if (marked.some(s => Math.abs(track.deltaS(apex.s,s)) < 63)) continue;
    const dir = Math.sign(apex.curvature);
    const edge = apex.width/2 + track.def.offroadWidth;
    if (track.inGap(apex.s) || track.onBridge(apex.s) || track.cliffEdgeAt(apex.s,dir) < edge) continue;
    const p = track.pointAt(apex.s, dir*(edge+.7));
    const base = matrix(p.x,p.y+3,p.z,1,1,1,p.heading-dir*.68);
    const place = (x:number,y:number,z:number,w:number,h:number,d:number,c:string,angle=0,lit=false) =>
      (lit ? batches.glow : batches.solid).add(box,base.clone().multiply(matrix(x,y,z,w,h,d,0,0,angle)),new THREE.Color(c));
    for (const side of [-1,1]) place(side*1.95,-2.6,0,.22,5,.23,'#323446');
    place(0,0,0,5.6,2.45,.32,sector?.trim ?? (track.def.scenery.jungle ? '#ffb03a' : '#ff408d'),0,true);
    place(0,0,-.18,5.39,2.24,.14,'#191735');
    for (const x of [-1.55,0,1.55]) for (const half of [-1,1])
      place(x,.39*half,-.29,1.28,.39,.09,'#fff3b0',-dir*half*.85,true);
    marked.push(apex.s);
  }
  box.dispose();
}
