/**
 * The twelve drivers. Each is built as three rigid pieces (torso, head, arm) so
 * the animation code can lean the torso, turn the head and aim the arms
 * without any skinning. Every piece is ONE vertex-coloured geometry that uses
 * the shared "detail" material.
 *
 * Driver space: origin at the hip (sitting point), +Z forward, Y up.
 *  - torso piece : origin = hip
 *  - head piece  : origin = neck; the head centre is about (0, 0.28, 0.03)
 *  - arm piece   : origin = shoulder, hand at (0, 0, ARM_LEN) (the right arm; the left is mirrored)
 * Shapes are rounded ellipsoids, capsules and cones, toy-like with big heads.
 */
import * as THREE from 'three';
import type { DriverLook } from '../../shared/characters';
import { PartBuilder, SURF, capsule, lathe, mix, roundBox, roundCone, shade, sphere, sweep, type Place, type Surf, type V3 } from './geo';
import { FACE_POSES, NEUTRAL_POSE, addFace, ellipsoidZ, type FacePose, type FaceSpec } from './face';

export const ARM_LEN = 0.5;
/** Pivot positions in driver space. */
export const NECK: V3 = [0, 0.44, 0.0];
export const SHOULDER_R: V3 = [0.17, 0.4, 0.03];

export interface DriverGeometries {
  torso: THREE.BufferGeometry;
  head: THREE.BufferGeometry;
  arm: THREE.BufferGeometry;
}

const EYE_WHITE = '#fbfbf6';
const EYE_DARK = '#1b1a22';
const PENGUIN_WHITE = '#f7f9ff';

/** Small helper bundle so species code reads like a description of the character. */
export class Piece {
  readonly b = new PartBuilder();
  // Three ellipsoid qualities: big shapes (heads, bellies) need many segments to look round.
  private readonly sphBig = sphere(32, 22);
  private readonly sph = sphere(18, 14);
  private readonly sphLo = sphere(8, 6);
  /**
   * Sphere quality for a part. `lo` = true/'low' forces the coarse sphere, 'mid' forces the medium one
   * (face parts use it so their vertex count never depends on the pose), otherwise it is chosen by size.
   */
  private pick(r: V3, lo: boolean | 'low' | 'mid') {
    if (lo === 'mid') return this.sph;
    const m = Math.max(r[0], r[1], r[2]);
    if (m >= 0.17 && !lo) return this.sphBig;
    return lo || m < 0.06 ? this.sphLo : this.sph;
  }

  /** Ellipsoid at p with radii r. */
  e(p: V3, r: V3 | number, color: string, surf: Surf = SURF.fur, rot: V3 = [0, 0, 0], lo: boolean | 'low' | 'mid' = false): this {
    const radii: V3 = typeof r === 'number' ? [r, r, r] : r;
    this.b.part(this.pick(radii, lo), { p, r: rot, s: radii }, color, surf);
    return this;
  }
  /** Mirrored ellipsoid pair (x -> -x). */
  ep(p: V3, r: V3 | number, color: string, surf: Surf = SURF.fur, rot: V3 = [0, 0, 0], lo = false): this {
    const radii: V3 = typeof r === 'number' ? [r, r, r] : r;
    this.b.partPair(this.pick(radii, lo), { p, r: rot, s: radii }, color, surf);
    return this;
  }
  /** A pair of inset markings, curved to the actual face instead of
   * embedding two flat discs. The recessed rim seals the edge on low LODs. */
  marking(center: V3, radii: V3, x: number, y: number, width: number, height: number, color: string, lift = .004): void {
    const surface = ellipsoidZ(center, radii);
    const points = [x, y, surface(x, y) + lift];
    const triangles: number[] = [];
    const mask = x === 0;
    const segments = mask ? 40 : 16;
    const rings = mask ? 8 : 2;
    for (let j = 1; j <= rings + 1; j++) {
      const ring = Math.min(1, j / rings);
      const depth = j > rings ? -.016 : lift;
      const start = points.length / 3;
      for (let i = 0; i < segments; i++) {
        const angle = i * Math.PI * 2 / segments;
        const u = x + width * ring * Math.cos(angle);
        // Chip's white bib dips in the middle above his beak.
        const dip = mask ? .065 * Math.max(0, Math.sin(angle)) ** 10 * ring ** 2 : 0;
        const v = y + height * ring * Math.sin(angle) - dip;
        points.push(u, v, surface(u, v) + depth);
        const a = start + i, b = start + (i + 1) % segments;
        if (start === 1) triangles.push(0, a, b);
        else triangles.push(a - segments, a, b, a - segments, b, b - segments);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
    g.setIndex(triangles);
    g.computeVertexNormals();
    if (mask) this.b.part(g, {}, color, SURF.fur);
    else this.b.partPair(g, {}, color, SURF.matte);
  }
  /** Rounded cone (base at p, pointing along the local +Y rotated by rot). */
  cone(p: V3, r: number, h: number, color: string, rot: V3 = [0, 0, 0], pair = false, surf: Surf = SURF.fur, bulge = 0.85): this {
    const g = roundCone(r, h, 14, bulge);
    if (pair) this.b.partPair(g, { p, r: rot }, color, surf);
    else this.b.part(g, { p, r: rot }, color, surf);
    return this;
  }
  /** Eye: white ball, coloured iris, pupil and a bright highlight. `look` offsets the pupil. */
  eye(x: number, y: number, z: number, r: number, opts: { iris?: string; pupil?: number; slant?: number; glow?: boolean } = {}): this {
    const side = Math.sign(x) || 1;
    this.e([x, y, z], [r, r * 1.12, r * 0.75], EYE_WHITE, SURF.eye, [0, 0, (opts.slant ?? 0) * side]);
    const pr = r * (opts.pupil ?? 0.62);
    if (opts.iris) this.e([x + side * 0.0, y - r * 0.02, z + r * 0.3], [pr * 1.05, pr * 1.15, pr * 0.6], opts.iris, SURF.eye);
    this.e([x, y - r * 0.03, z + r * 0.42], [pr * 0.62, pr * 0.78, pr * 0.4], EYE_DARK, SURF.eye);
    this.e([x - side * r * 0.2 + r * 0.12, y + r * 0.3, z + r * 0.62], [r * 0.2, r * 0.22, r * 0.12], '#ffffff', SURF.glow, [0, 0, 0], true);
    return this;
  }
  /** Smooth curved line (mouth, brow, whisker): a thin tube through points. */
  line(points: V3[], r: number, color: string, surf: Surf = SURF.matte, pair = false): this {
    const g = sweep(points, r, Math.max(8, points.length * 6), 6);
    const cap = this.sphLo;
    if (pair) {
      this.b.partPair(g, {}, color, surf);
      this.b.partPair(cap, { p: points[0], s: r }, color, surf);
      this.b.partPair(cap, { p: points[points.length - 1], s: r }, color, surf);
    } else {
      this.b.part(g, {}, color, surf);
      this.b.part(cap, { p: points[0], s: r }, color, surf);
      this.b.part(cap, { p: points[points.length - 1], s: r }, color, surf);
    }
    return this;
  }
  rbox(p: V3, size: V3, r: number, color: string, surf: Surf = SURF.plastic, rot: V3 = [0, 0, 0]): this {
    this.b.part(roundBox(size[0], size[1], size[2], r), { p, r: rot }, color, surf);
    return this;
  }
  build(): THREE.BufferGeometry {
    return this.b.build().detail!;
  }
}

interface Palette {
  P: string;
  S: string;
  /** Darker primary (shadows, shoes, inner ears). */
  D: string;
  /** Lighter primary. */
  L: string;
}

export type Species = DriverLook['species'];

interface SpeciesBuild {
  torso: (p: Piece, c: Palette) => void;
  /** The head WITHOUT eyes, brows and mouth (those come from `face`, so they can change shape). */
  head: (p: Piece, c: Palette) => void;
  /** Where the eyes, brows and mouth go (see face.ts). */
  face: (c: Palette) => FaceSpec;
  /** Arm colours: sleeve, hand. */
  arm: (c: Palette) => { sleeve: string; hand: string; glove?: boolean; surf?: Surf };
}

/** Shared body: egg-shaped torso, belly patch, seated legs with shoes. */
function baseBody(p: Piece, o: { body: string; belly?: string; pants?: string; shoes: string; w?: number; round?: number }): void {
  const w = o.w ?? 1;
  const rd = o.round ?? 1;
  // Torso egg: wider at the bottom.
  p.e([0, 0.22, 0], [0.2 * w, 0.25, 0.19 * w], o.body);
  p.e([0, 0.1, 0.0], [0.22 * w * rd, 0.16, 0.2 * w * rd], o.body);
  if (o.belly) p.e([0, 0.2, 0.12 * w], [0.14 * w, 0.17, 0.105], o.belly);
  // Legs: knees bent, feet on the floor just ahead of them. They are part of the rigid torso, so stretched-out legs would
  // sweep through the steering wheel and the engine whenever the driver hops or spins; bent ones stay under the body.
  const legColor = o.pants ?? o.body;
  for (const sx of [1, -1]) addLeg(p, sx, 0.074, legColor, SURF.fur, o.shoes);
}

/** One bent leg with a shoe (`sx` = side, `r` = thickness). */
function addLeg(p: Piece, sx: number, r: number, color: string, surf: Surf, shoe: string, kneePad = color): void {
  const hip: V3 = [0.1 * sx, 0.06, 0.04];
  const knee: V3 = [0.135 * sx, 0.155, 0.21];
  const ankle: V3 = [0.125 * sx, 0.055, 0.285];
  p.b.part(sweep([hip, [0.118 * sx, 0.125, 0.12], knee], r, 12, 10), {}, color, surf);
  p.b.part(sweep([knee, [0.132 * sx, 0.11, 0.26], ankle], r * 0.92, 10, 10), {}, color, surf);
  p.e(knee, r * 1.05, kneePad, surf, [0, 0, 0], true);
  p.e([0.125 * sx, 0.03, 0.305], [0.082, 0.058, 0.105], shoe, SURF.gloss, [0, 0, 0], true);
}

/** Head ball (an ellipsoid) in head space. */
const HEAD_C: V3 = [0, 0.28, 0.03];

const SPECIES: Record<Species, SpeciesBuild> = {
  // --- CHICK ------------------------------------------------------------------------
  chick: {
    torso(p, c) {
      baseBody(p, { body: c.P, belly: c.L, shoes: c.S, w: 1.0 });
      // Tail feathers.
      p.cone([0, 0.18, -0.15], 0.06, 0.22, c.D, [-1.6, 0, 0]);
      p.cone([0.07, 0.2, -0.14], 0.05, 0.18, c.P, [-1.6, 0.0, -0.5]);
      p.cone([-0.07, 0.2, -0.14], 0.05, 0.18, c.P, [-1.6, 0.0, 0.5]);
    },
    head(p, c) {
      p.e(HEAD_C, [0.31, 0.28, 0.28], c.P);
      // Cheek blush, upper beak (the lower beak is hinged, see the face) and a little tuft.
      p.marking(HEAD_C, [.31, .28, .28], .194, .195, .045, .029, '#ff9aa8');
      p.e([0, 0.26, 0.32], [0.075, 0.04, 0.09], c.S, SURF.gloss);
      p.cone([0, 0.5, 0.02], 0.045, 0.17, c.P, [0.4, 0, 0]);
      p.cone([0.03, 0.5, 0.02], 0.04, 0.14, c.L, [0.35, 0, -0.5]);
      p.cone([-0.03, 0.5, 0.02], 0.04, 0.14, c.L, [0.35, 0, 0.5]);
    },
    face: (c) => ({
      eye: { x: 0.115, y: 0.34, z: 0.235, r: 0.09 },
      white: EYE_WHITE, pupil: EYE_DARK, pupilK: 0.5, lid: c.P,
      brow: { color: c.D, maxY: 0.5, liftK: 0.6, surfZ: ellipsoidZ(HEAD_C, [0.31, 0.28, 0.28]) },
      // Bird: no mouth line, the lower beak opens instead.
      beak: { hinge: [0.24, 0.25], off: [-0.015, 0.05], r: [0.062, 0.028, 0.075], tilt: 0, color: shade(c.S, 0.85), inside: '#7a2a1c', maxOpen: 0.55, gape: 0.05 },
    }),
    arm: (c) => ({ sleeve: c.P, hand: c.S }),
  },

  // --- CAT --------------------------------------------------------------------------
  cat: {
    torso(p, c) {
      baseBody(p, { body: c.P, belly: c.L, shoes: c.S });
      // Curled tail rising behind the seat with a pink tip.
      p.b.part(sweep([[0, 0.14, -0.15], [0, 0.16, -0.35], [0, 0.27, -0.47], [0.02, 0.47, -0.42]], (t) => 0.05 - 0.018 * t, 16, 8), {}, c.P, SURF.fur);
      p.e([0.02, 0.48, -0.41], 0.045, c.S, SURF.fur);
      p.e([0.01, 0.33, -0.462], [0.052, 0.03, 0.052], '#b8a99a', SURF.fur);
    },
    head(p, c) {
      p.e(HEAD_C, [0.32, 0.26, 0.26], c.P);
      // Triangular ears with pink insides.
      p.cone([0.17, 0.4, -0.02], 0.1, 0.2, c.P, [0.1, 0, -0.3], true);
      p.cone([0.17, 0.41, 0.0], 0.065, 0.15, c.S, [0.2, 0, -0.3], true, SURF.matte);
      // Forehead stripes and cheeks.
      for (const dx of [-0.06, 0, 0.06]) p.e([dx, 0.5, 0.15], [0.017, 0.045, 0.012], '#b4a79a', SURF.matte, [0.9, 0, dx * -3]);
      p.ep([0.2, 0.19, 0.2], [0.07, 0.045, 0.05], c.L, SURF.fur);
      // Nose and whiskers (the eyes and mouth come from the face).
      p.e([0, 0.255, 0.283], [0.03, 0.022, 0.02], c.S, SURF.gloss);
      p.line([[0, 0.24, 0.285], [0, 0.215, 0.285]], 0.005, '#8a7f78');
      for (const [dy, dz] of [[0.03, 0.04], [0, 0.0], [-0.03, -0.05]] as const) {
        p.line([[0.1, 0.22 + dy * 0.3, 0.27], [0.22, 0.22 + dy, 0.27 + dz * 0.5], [0.34, 0.22 + dy * 2, 0.22 + dz]], 0.004, '#fbfbfb', SURF.matte, true);
      }
    },
    face: (c) => ({
      eye: { x: 0.12, y: 0.31, z: 0.247, r: 0.084 },
      white: EYE_WHITE, iris: '#46b86f', pupil: EYE_DARK, pupilK: 0.49, slit: 0.85, lid: c.P,
      brow: { color: '#7a6d64', maxY: 0.47, surfZ: ellipsoidZ(HEAD_C, [0.32, 0.26, 0.26]) },
      mouth: { y: 0.2, w: 0.07, color: '#8a7f78', inside: '#7a2a3a', surfZ: ellipsoidZ(HEAD_C, [0.32, 0.26, 0.26]) },
    }),
    arm: (c) => ({ sleeve: c.P, hand: c.P }),
  },

  // --- FROG -------------------------------------------------------------------------
  frog: {
    torso(p, c) {
      baseBody(p, { body: c.P, belly: c.S, shoes: c.D, w: 1.0, round: 1.08 });
      // Back spots.
      p.e([0.1, 0.33, -0.16], [0.045, 0.045, 0.02], c.D, SURF.fur, [0.4, 0, 0], true);
      p.e([-0.08, 0.2, -0.18], [0.04, 0.04, 0.02], c.D, SURF.fur, [0.4, 0, 0], true);
    },
    head(p, c) {
      p.e([0, 0.23, 0.03], [0.34, 0.22, 0.27], c.P);
      // Eye bulges up on top of the head (the eyeball itself comes from the face).
      for (const sx of [1, -1]) p.e([0.16 * sx, 0.44, 0.07], 0.115, c.P);
      // Nostrils, cheeks, head spots.
      p.ep([0.06, 0.255, 0.285], [0.014, 0.01, 0.01], '#27543a', SURF.matte, [0, 0, 0], true);
      p.marking([0, .23, .03], [.34, .22, .27], .227, .224, .039, .023, '#ff9fb0');
      p.ep([0.08, 0.38, 0.19], [0.035, 0.02, 0.03], c.D, SURF.fur, [0.3, 0, 0], true);
    },
    face: (c) => ({
      eye: { x: 0.16, y: 0.47, z: 0.15, r: 0.092 },
      white: EYE_WHITE, pupil: EYE_DARK, pupilK: 0.58, zk: 0.76, lid: c.P,
      brow: { color: '#27543a', maxY: 0.545, liftK: 0.7, surfZ: ellipsoidZ([0.16, 0.44, 0.07], [0.115, 0.115, 0.115]) },
      mouth: { y: 0.16, w: 0.19, color: '#27543a', inside: '#4a1a24', surfZ: ellipsoidZ([0, 0.23, 0.03], [0.34, 0.22, 0.27]) },
    }),
    arm: (c) => ({ sleeve: c.P, hand: c.S }),
  },

  // --- ASTRONAUT ----------------------------------------------------------------------
  astronaut: {
    torso(p, c) {
      baseBody(p, { body: c.P, belly: undefined, pants: c.P, shoes: c.S, w: 1.02 });
      // Chest control panel with buttons, belt and backpack.
      p.rbox([0, 0.27, 0.17], [0.17, 0.12, 0.04], 0.02, c.S, SURF.gloss, [-0.2, 0, 0]);
      p.e([-0.04, 0.28, 0.197], 0.012, '#ff5a4a', SURF.glow, [0, 0, 0], true);
      p.e([0.0, 0.28, 0.2], 0.012, '#ffd84a', SURF.glow, [0, 0, 0], true);
      p.e([0.04, 0.28, 0.197], 0.012, '#6fe0ff', SURF.glow, [0, 0, 0], true);
      p.b.part(lathe([[0.215, 0.0], [0.225, 0.02], [0.225, 0.06], [0.215, 0.08]], 20), { p: [0, 0.12, 0] }, c.S, SURF.gloss);
      // (Kept low, its lamp on the back plate: the big helmet turns right above it.)
      p.rbox([0, 0.21, -0.25], [0.26, 0.29, 0.17], 0.07, shade(c.P, 0.82), SURF.plastic);
      p.rbox([0, 0.21, -0.335], [0.18, 0.21, 0.03], 0.012, c.S, SURF.gloss);
      p.e([0.0, 0.265, -0.345], [0.04, 0.035, 0.03], '#ff5a4a', SURF.glow, [0, 0, 0], true);
    },
    head(p, c) {
      // Big glossy helmet, dark visor with a bright rim, ear modules and an antenna.
      p.e([0, 0.3, 0.0], 0.34, c.P, SURF.gloss);
      p.e([0, 0.3, 0.19], [0.255, 0.21, 0.17], '#17284a', SURF.glass);
      // Visor rim: thin torus-like ring made of a sweep around the visor outline.
      // Find where the visor ellipsoid meets the helmet sphere (numerically) and lay a ring along that curve.
      const rim: V3[] = [];
      for (let i = 0; i < 28; i++) {
        const a = (i / 28) * Math.PI * 2;
        let lo = 0;
        let hi = 1.2;
        for (let k = 0; k < 24; k++) {
          const sc = (lo + hi) / 2;
          const x = Math.cos(a) * 0.255 * sc;
          const y = Math.sin(a) * 0.21 * sc;
          const z = Math.sqrt(Math.max(0, 0.34 * 0.34 - x * x - y * y));
          const f = (x / 0.255) ** 2 + (y / 0.21) ** 2 + ((z - 0.19) / 0.17) ** 2 - 1;
          if (f < 0) lo = sc;
          else hi = sc;
        }
        const x = Math.cos(a) * 0.255 * lo;
        const y = Math.sin(a) * 0.21 * lo;
        rim.push([x, 0.3 + y, Math.sqrt(Math.max(0, 0.34 * 0.34 - x * x - y * y))]);
      }
      p.b.part(sweep(rim, 0.016, 28, 6, true), {}, c.S, SURF.gloss);
      // (Friendly eyes, brows and a mouth are drawn on the visor by the face.)
      // Visor gloss streak.
      p.e([0.14, 0.4, 0.31], [0.07, 0.015, 0.03], '#ffffff', SURF.glow, [0.2, 0.5, -0.5], true);
      // Ear modules and a bobble antenna.
      for (const sx of [1, -1]) {
        p.b.part(lathe([[0, -0.05], [0.07, -0.05], [0.07, 0.05], [0, 0.05]], 14), { p: [0.335 * sx, 0.3, 0.0], r: [0, 0, Math.PI / 2 * -sx] }, c.S, SURF.gloss);
      }
      p.line([[0.08, 0.6, -0.12], [0.1, 0.7, -0.15], [0.12, 0.78, -0.16]], 0.012, '#c8ced8', SURF.metal);
      p.e([0.12, 0.8, -0.16], 0.036, '#ff5a4a', SURF.glow, [0, 0, 0], true);
      // Neck seal ring.
      p.b.part(lathe([[0.15, -0.02], [0.18, -0.01], [0.18, 0.04], [0.15, 0.05]], 20), {}, c.S, SURF.gloss);
    },
    face: () => {
      const visor = ellipsoidZ([0, 0.3, 0.19], [0.255, 0.21, 0.17]);
      return {
        eye: { x: 0.095, y: 0.31, z: 0.335, r: 0.052 },
        white: '#d8f4ff', whiteSurf: SURF.glow, pupil: '#0b1220', pupilK: 0.52, zk: 0.4, lid: '#17284a',
        brow: { color: '#d8f4ff', surf: SURF.glow, thick: 0.12, maxY: 0.46, surfZ: visor },
        mouth: { y: 0.195, w: 0.06, color: '#d8f4ff', surf: SURF.glow, inside: '#0b1220', tongue: '#ff8aa0', surfZ: visor },
      };
    },
    arm: (c) => ({ sleeve: c.P, hand: c.S, glove: true, surf: SURF.plastic }),
  },

  // --- ROBOT ------------------------------------------------------------------------
  robot: {
    torso(p, c) {
      const metal = c.P;
      p.rbox([0, 0.24, 0.0], [0.4, 0.48, 0.34], 0.12, metal, SURF.metal);
      p.rbox([0, 0.09, 0.0], [0.44, 0.2, 0.38], 0.09, shade(metal, 0.82), SURF.metal);
      p.b.part(lathe([[0.2, 0.18], [0.215, 0.19], [0.215, 0.215], [0.2, 0.225]], 20), {}, '#33363d', SURF.plastic);
      // Chest plate with a glowing core.
      p.rbox([0, 0.28, 0.16], [0.2, 0.2, 0.05], 0.04, c.S, SURF.gloss, [-0.15, 0, 0]);
      p.e([0, 0.28, 0.19], [0.06, 0.06, 0.025], '#fffbd6', SURF.glow, [0, 0, 0], true);
      p.rbox([0, 0.34, -0.2], [0.26, 0.3, 0.12], 0.04, shade(metal, 0.7), SURF.metal);
      // Legs: plain capsules + boots, dark knee joints.
      for (const sx of [1, -1]) addLeg(p, sx, 0.07, shade(metal, 0.85), SURF.metal, c.S, '#33363d');
    },
    head(p, c) {
      p.b.part(roundBox(0.52, 0.4, 0.44, 0.13), { p: [0, 0.27, 0.0] }, c.P, SURF.metal);
      // Dark screen; the glowing eyes, brows and mouth are drawn on it by the face.
      p.rbox([0, 0.28, 0.185], [0.42, 0.28, 0.1], 0.06, '#0d1219', SURF.gloss);
      // Ear discs, neck and antenna.
      for (const sx of [1, -1]) {
        p.b.part(lathe([[0, -0.03], [0.065, -0.03], [0.065, 0.03], [0, 0.03]], 14), { p: [0.27 * sx, 0.27, 0.0], r: [0, 0, Math.PI / 2 * -sx] }, shade(c.P, 0.7), SURF.metal);
        p.b.part(lathe([[0, 0.028], [0.04, 0.03], [0.04, 0.045], [0, 0.047]], 12), { p: [0.27 * sx, 0.27, 0.0], r: [0, 0, Math.PI / 2 * -sx] }, c.S, SURF.glow);
      }
      p.b.part(lathe([[0.07, -0.02], [0.09, 0.0], [0.09, 0.05], [0.07, 0.07]], 14), {}, '#33363d', SURF.metal);
      p.line([[0.0, 0.46, -0.02], [0.02, 0.58, -0.02], [0.0, 0.68, 0.0]], 0.013, '#9aa3b0', SURF.metal);
      p.e([0, 0.7, 0.0], 0.045, c.S, SURF.glow);
    },
    face: (c) => ({
      eye: { x: 0.105, y: 0.32, z: 0.238, r: 0.062 },
      white: c.S, whiteSurf: SURF.glow, pupil: '#fffbd6', pupilK: 0.0001, zk: 0.2, lid: '#0d1219',
      brow: { color: c.S, surf: SURF.glow, thick: 0.14, maxY: 0.405, surfZ: () => 0.236 },
      mouth: { y: 0.2, w: 0.09, color: c.S, surf: SURF.glow, inside: '#0d1219', teeth: c.S, tongue: '#ff8a5a', surfZ: () => 0.24 },
    }),
    arm: (c) => ({ sleeve: shade(c.P, 0.85), hand: c.S, surf: SURF.metal }),
  },

  // --- FOX --------------------------------------------------------------------------
  fox: {
    torso(p, c) {
      baseBody(p, { body: c.P, belly: c.S, shoes: '#4a3026', w: 0.95 });
      // Big bushy tail with a cream tip. It rises behind the seat (and stays within 0.52 of the hip) so it
      // never pokes into an engine, a wing or a tail fin (see the clearance test).
      p.b.part(sweep([[0, 0.15, -0.13], [0, 0.19, -0.29], [0, 0.31, -0.4], [0.02, 0.45, -0.43]], (t) => 0.05 + 0.07 * Math.sin(Math.PI * Math.min(1, t * 1.1)) , 22, 12), {}, c.P, SURF.fur);
      p.e([0.025, 0.5, -0.44], [0.08, 0.1, 0.08], c.S, SURF.fur, [0.3, 0, 0]);
    },
    head(p, c) {
      p.e(HEAD_C, [0.31, 0.25, 0.25], c.P);
      // Muzzle with a dark nose, cream cheek tufts.
      p.e([0, 0.2, 0.25], [0.11, 0.085, 0.16], c.S, SURF.fur);
      p.e([0, 0.236, 0.4], [0.038, 0.03, 0.03], '#2b1c16', SURF.gloss);
      p.ep([0.22, 0.18, 0.1], [0.12, 0.05, 0.1], c.S, SURF.fur, [0, 0.5, 0.35]);
      // Tall ears with dark tips and cream inner.
      p.cone([0.16, 0.43, -0.03], 0.105, 0.3, c.P, [0.05, 0, -0.32], true, SURF.fur, 0.95);
      p.cone([0.165, 0.45, 0.0], 0.062, 0.22, c.S, [0.1, 0, -0.32], true, SURF.fur, 0.95);
      p.cone([0.228, 0.635, -0.03], 0.034, 0.074, '#3a241b', [0.05, 0, -0.32], true, SURF.fur, 0.95);
      // (Sly slanted eyes with amber irises, brows and the mouth come from the face.)
    },
    face: () => ({
      eye: { x: 0.115, y: 0.31, z: 0.223, r: 0.078 },
      white: EYE_WHITE, iris: '#e9a21e', pupil: EYE_DARK, pupilK: 0.5, slit: 0.82, slant: -0.35, lid: '#e8742c',
      brow: { color: '#3a241b', maxY: 0.46, surfZ: ellipsoidZ(HEAD_C, [0.31, 0.25, 0.25]) },
      mouth: { y: 0.185, w: 0.065, color: '#3a241b', inside: '#5a1c1c', surfZ: ellipsoidZ([0, 0.2, 0.25], [0.11, 0.085, 0.16]) },
    }),
    arm: (c) => ({ sleeve: c.P, hand: '#4a3026' }),
  },

  // --- BEAR -------------------------------------------------------------------------
  bear: {
    torso(p, c) {
      baseBody(p, { body: c.P, belly: c.S, shoes: c.D, w: 1.12, round: 1.08 });
      p.e([0, 0.14, -0.2], [0.09, 0.09, 0.07], c.P, SURF.fur); // little round tail
    },
    head(p, c) {
      p.e(HEAD_C, [0.34, 0.3, 0.3], c.P);
      // Round ears with tan insides.
      p.ep([0.24, 0.52, -0.02], 0.115, c.P);
      p.ep([0.24, 0.52, 0.04], [0.07, 0.07, 0.04], c.S, SURF.fur, [0, 0.2, 0], true);
      // Muzzle, nose, mouth.
      p.e([0, 0.2, 0.28], [0.15, 0.115, 0.1], c.S, SURF.fur);
      p.e([0, 0.255, 0.365], [0.055, 0.036, 0.03], '#241713', SURF.gloss);
      // (Small eyes, thick brows and the mouth come from the face.)
      p.marking(HEAD_C, [.34, .3, .3], .219, .202, .04, .026, '#e58f8f');
    },
    face: (c) => ({
      eye: { x: 0.125, y: 0.34, z: 0.262, r: 0.062 },
      white: EYE_WHITE, pupil: '#1a1514', pupilK: 0.62, lid: c.P,
      brow: { color: '#2a1b15', thick: 0.26, maxY: 0.5, surfZ: ellipsoidZ(HEAD_C, [0.34, 0.3, 0.3]) },
      mouth: { y: 0.165, w: 0.07, color: '#241713', inside: '#4a1a1a', surfZ: ellipsoidZ([0, 0.2, 0.28], [0.15, 0.115, 0.1]) },
    }),
    arm: (c) => ({ sleeve: c.P, hand: c.D }),
  },

  // --- DINO -------------------------------------------------------------------------
  dino: {
    torso(p, c) {
      baseBody(p, { body: c.P, belly: c.S, shoes: c.D, w: 1.04 });
      // Thick tail (short, curling up so it clears engines, wings and fins) and row of rounded back spikes.
      p.b.part(sweep([[0, 0.13, -0.1], [0, 0.16, -0.27], [0, 0.25, -0.38], [0, 0.4, -0.45]], (t) => 0.09 * (1 - 0.8 * t) + 0.015, 22, 10), {}, c.P, SURF.fur);
      p.cone([0, 0.42, -0.15], 0.055, 0.13, c.S, [-0.75, 0, 0]);
      p.cone([0, 0.32, -0.2], 0.06, 0.14, c.S, [-1.0, 0, 0]);
      p.cone([0, 0.23, -0.3], 0.05, 0.1, c.S, [-0.75, 0, 0]);
      p.cone([0, 0.33, -0.39], 0.036, 0.08, c.S, [-0.5, 0, 0]);
    },
    head(p, c) {
      p.e(HEAD_C, [0.28, 0.25, 0.27], c.P);
      // Long snout with nostrils, lighter jaw, smile and a few teeth.
      p.e([0, 0.2, 0.3], [0.17, 0.12, 0.2], c.P);
      p.e([0, 0.13, 0.31], [0.15, 0.06, 0.18], c.S, SURF.fur);
      p.ep([0.05, 0.275, 0.46], [0.016, 0.012, 0.012], '#1f3d34', SURF.matte, [0, 0, 0], true);
      // (Brows, big yellow eyes and the mouth come from the face.)
      // Crest of rounded spikes down the back of the head.
      p.cone([0, 0.5, 0.1], 0.05, 0.12, c.S, [-0.4, 0, 0]);
      p.cone([0, 0.5, -0.02], 0.055, 0.14, c.S, [-0.7, 0, 0]);
      p.cone([0, 0.44, -0.14], 0.05, 0.12, c.S, [-1.0, 0, 0]);
    },
    face: (c) => ({
      eye: { x: 0.125, y: 0.365, z: 0.2, r: 0.077 },
      white: EYE_WHITE, iris: '#e8c326', pupil: EYE_DARK, pupilK: 0.49, slit: 0.85, lid: c.P,
      brow: { color: c.D, thick: 0.22, maxY: 0.52, surfZ: ellipsoidZ(HEAD_C, [0.28, 0.25, 0.27]) },
      mouth: { y: 0.165, w: 0.115, color: '#1f3d34', inside: '#4a1a24', surfZ: ellipsoidZ([0, 0.2, 0.3], [0.17, 0.12, 0.2]) },
    }),
    arm: (c) => ({ sleeve: c.P, hand: c.P }),
  },

  // --- PENGUIN ----------------------------------------------------------------------
  penguin: {
    torso(p, c) {
      baseBody(p, { body: c.P, belly: PENGUIN_WHITE, shoes: c.S, w: 1.0 });
      // Short pointed tail wedge behind the seat.
      p.cone([0, 0.2, -0.17], 0.07, 0.16, c.P, [-1.3, 0, 0]);
    },
    head(p, c) {
      p.e(HEAD_C, [0.3, 0.27, 0.27], c.P);
      // White face mask that wraps under the eyes, orange cheek dabs, flat orange upper beak (the lower half is hinged, see the face) and a crest of feathers.
      p.marking(HEAD_C, [.3, .27, .27], 0, .232, .225, .187, PENGUIN_WHITE, .005);
      p.marking(HEAD_C, [.3, .27, .27], .139, .204, .038, .025, c.S, .009);
      p.e([0, 0.245, 0.335], [0.07, 0.03, 0.1], c.S, SURF.gloss, [0.12, 0, 0]);
      p.cone([0, 0.5, 0.0], 0.04, 0.12, c.P, [-0.3, 0, 0]);
      p.cone([0.045, 0.49, 0.0], 0.035, 0.1, c.P, [-0.25, 0, -0.45]);
      p.cone([-0.045, 0.49, 0.0], 0.035, 0.1, c.P, [-0.25, 0, 0.45]);
    },
    face: (c) => {
      const head = ellipsoidZ(HEAD_C, [0.3, 0.27, 0.27]);
      const surf = (x: number, y: number) => head(x, y) + .005;
      return {
        eye: { x: 0.105, y: 0.34, z: 0.245, r: 0.078 },
        white: EYE_WHITE, pupil: EYE_DARK, pupilK: 0.55, lid: PENGUIN_WHITE,
        brow: { color: c.P, maxY: 0.5, surfZ: surf },
        beak: { hinge: [0.225, 0.25], off: [-0.02, 0.07], r: [0.058, 0.024, 0.085], tilt: 0.1, color: shade(c.S, 0.8), inside: '#7a2a1c', maxOpen: 0.5, gape: 0.05 },
      };
    },
    arm: (c) => ({ sleeve: c.P, hand: c.P }),
  },

  // --- OWL --------------------------------------------------------------------------
  owl: {
    torso(p, c) {
      baseBody(p, { body: c.P, belly: c.S, shoes: '#e8a23a', w: 1.02 });
      // Scalloped chest feathers (little dark crescents on the belly) and a fan of tail feathers.
      for (const [x, y] of [[-0.05, 0.3], [0.05, 0.3], [0, 0.22], [-0.07, 0.15], [0.07, 0.15]] as const) {
        const z = 0.12 + 0.105 * Math.sqrt(Math.max(0, 1 - (x / 0.143) ** 2 - ((y - 0.2) / 0.173) ** 2));
        p.e([x, y, z + 0.004], [0.034, 0.02, 0.01], shade(c.P, 0.8), SURF.matte, [0.3, 0, 0], true);
      }
      p.cone([0, 0.16, -0.16], 0.055, 0.2, c.D, [-1.9, 0, 0]);
      p.cone([0.06, 0.17, -0.15], 0.05, 0.17, c.P, [-1.9, 0, -0.45]);
      p.cone([-0.06, 0.17, -0.15], 0.05, 0.17, c.P, [-1.9, 0, 0.45]);
    },
    head(p, c) {
      p.e(HEAD_C, [0.34, 0.27, 0.27], c.P);
      // Two big cream facial discs, pointed ear tufts, a small hooked beak.
      p.ep([0.125, 0.31, 0.2], [0.18, 0.16, 0.12], c.S);
      p.cone([0.19, 0.46, 0.0], 0.065, 0.2, c.P, [0.1, 0, -0.45], true);
      p.cone([0.19, 0.465, 0.02], 0.04, 0.13, c.D, [0.15, 0, -0.45], true);
      p.cone([0, 0.3, 0.3], 0.045, 0.1, '#f0a020', [Math.PI / 2 + 0.45, 0, 0], false, SURF.gloss);
      // Brow feather ridge.
      p.ep([0.1, 0.45, 0.12], [0.09, 0.025, 0.05], c.D, SURF.fur, [0.5, 0, 0.2], true);
    },
    face: (c) => {
      const disc = ellipsoidZ([0.125, 0.31, 0.2], [0.18, 0.16, 0.12]);
      const head = ellipsoidZ(HEAD_C, [0.34, 0.27, 0.27]);
      const surf = (x: number, y: number) => Math.max(disc(x, y), head(x, y));
      return {
        eye: { x: 0.125, y: 0.32, z: 0.285, r: 0.09 },
        white: '#fff7e0', iris: '#f4b21c', pupil: EYE_DARK, pupilK: 0.48, lid: c.S,
        brow: { color: c.D, thick: 0.18, maxY: 0.46, surfZ: surf },
        beak: { hinge: [0.275, 0.26], off: [-0.012, 0.055], r: [0.03, 0.014, 0.042], tilt: 0.3, color: '#d98a14', inside: '#5a2418', maxOpen: 0.6, gape: 0.03 },
      };
    },
    arm: (c) => ({ sleeve: c.P, hand: c.D }),
  },

  // --- RHINO ------------------------------------------------------------------------
  rhino: {
    torso(p, c) {
      baseBody(p, { body: c.P, belly: c.L, shoes: c.D, w: 1.12, round: 1.08 });
      // Armour-plate folds across the back and a short tail with a tuft.
      for (const [y, z] of [[0.3, -0.17], [0.2, -0.2]] as const) p.e([0, y, z], [0.17, 0.02, 0.04], c.D, SURF.fur, [-0.7, 0, 0], true);
      p.b.part(sweep([[0, 0.12, -0.2], [0, 0.1, -0.3], [0, 0.17, -0.34]], 0.022, 10, 8), {}, c.D, SURF.fur);
      p.e([0, 0.18, -0.35], 0.035, shade(c.D, 0.6), SURF.fur, [0, 0, 0], true);
    },
    head(p, c) {
      p.e(HEAD_C, [0.33, 0.27, 0.3], c.P);
      // Broad snout (no nostrils: they read as a second pair of eyes), big front horn and a small second one, small round ears.
      p.e([0, 0.19, 0.28], [0.19, 0.13, 0.17], c.L, SURF.fur);
      p.cone([0, 0.35, 0.44], 0.088, 0.3, c.S, [0.5, 0, 0], false, SURF.gloss, 1);
      p.e([0, 0.27, 0.4], [0.1, 0.045, 0.085], c.D, SURF.fur, [0.5, 0, 0]); // the skin fold the horn grows out of
      p.cone([0, 0.43, 0.27], 0.055, 0.14, c.S, [0.35, 0, 0], false, SURF.gloss, 0.9);
      // Rounded, upright trumpet ears (pointed ones made him look like a cat).
      p.ep([0.235, 0.5, -0.05], [0.062, 0.105, 0.045], c.P, SURF.fur, [0, 0, -0.45]);
      p.ep([0.24, 0.5, -0.018], [0.036, 0.073, 0.028], '#d99aa6', SURF.matte, [0, 0, -0.45], true);
      p.marking(HEAD_C, [.33, .27, .3], .23, .201, .034, .024, '#e58f9f');
    },
    face: (c) => ({
      eye: { x: 0.16, y: 0.355, z: 0.225, r: 0.07 },
      white: EYE_WHITE, pupil: EYE_DARK, pupilK: 0.66, lid: c.P,
      brow: { color: c.D, thick: 0.24, maxY: 0.5, surfZ: ellipsoidZ(HEAD_C, [0.33, 0.27, 0.3]) },
      mouth: { y: 0.14, w: 0.085, color: shade(c.D, 0.55), inside: '#4a1a24', surfZ: ellipsoidZ([0, 0.19, 0.28], [0.19, 0.13, 0.17]) },
    }),
    arm: (c) => ({ sleeve: c.P, hand: c.D }),
  },

  // --- ELEPHANT ---------------------------------------------------------------------
  elephant: {
    torso(p, c) {
      baseBody(p, { body: c.P, belly: c.L, shoes: c.D, w: 1.1, round: 1.08 });
      // Little tuft-tailed tail.
      p.e([0, 0.14, -0.2], [0.05, 0.07, 0.05], c.P, SURF.fur);
      p.e([0, 0.09, -0.23], 0.035, c.D, SURF.fur, [0, 0, 0], true);
    },
    head(p, c) {
      p.e(HEAD_C, [0.32, 0.29, 0.28], c.P);
      // Big floppy ears with pink insides, flaring out sideways.
      // Wide discs that face forwards: from the front AND from behind the kart they are what says "elephant".
      p.ep([0.43, 0.37, -0.03], [0.19, 0.235, 0.045], c.P, SURF.fur, [0, 0.3, -0.12]);
      p.ep([0.435, 0.365, 0.005], [0.145, 0.185, 0.03], c.S, SURF.matte, [0, 0.3, -0.12], true);
      // Trunk: hangs from the face and curls up at the tip, with two small ivory tusks beside it.
      // Built as a chain of overlapping balls, NOT a `sweep` tube: the sweep's rings twisted at the tight
      // curl and some quads came out inside-out (backface-culled = the invisible gap). Balls can't flip.
      const trunk = new THREE.CatmullRomCurve3([[0, 0.3, 0.25], [0, 0.22, 0.33], [0, 0.17, 0.385], [0, 0.15, 0.425], [0, 0.17, 0.455], [0, 0.2, 0.46]].map((q) => new THREE.Vector3(...q)), false, 'centripetal');
      for (let i = 0; i <= 14; i++) {
        const t = i / 14;
        const q = trunk.getPointAt(t);
        p.e([0, q.y, q.z], 0.082 - 0.035 * t, c.P, SURF.fur, [0, 0, 0], 'mid');
      }
      for (const sx of [1, -1]) p.cone([0.1 * sx, 0.14, 0.28], 0.032, 0.13, '#fff4dc', [1.9, 0, -0.35 * sx], false, SURF.gloss);
      p.cone([0, 0.52, 0.0], 0.05, 0.09, c.D, [0.2, 0, 0]); // small head tuft
    },
    face: (c) => ({
      eye: { x: 0.14, y: 0.37, z: 0.225, r: 0.062 },
      white: EYE_WHITE, pupil: EYE_DARK, pupilK: 0.62, lid: c.P,
      brow: { color: c.D, maxY: 0.52, surfZ: ellipsoidZ(HEAD_C, [0.32, 0.29, 0.28]) },
    }),
    arm: (c) => ({ sleeve: c.P, hand: c.P }),
  },
};

/** Build the arm piece (right arm, rest hand at (0, 0, ARM_LEN)): upper arm, bent elbow, forearm, hand. */
function buildArm(sleeve: string, hand: string, surf: Surf, glove: boolean): THREE.BufferGeometry {
  const p = new Piece();
  const L = ARM_LEN;
  const elbow: V3 = [0.075, -0.03, L * 0.5];
  const r = 0.058;
  p.b.part(sweep([[0, 0, 0], [elbow[0] * 0.6, elbow[1] * 0.6, L * 0.28], elbow], r, 14, 10), {}, sleeve, surf);
  p.e(elbow, r * 1.02, sleeve, surf, [0, 0, 0], true);
  p.b.part(sweep([elbow, [0.04, -0.02, L * 0.78], [0, 0, L * 0.94]], r * 0.92, 14, 10), {}, sleeve, surf);
  p.e([0, 0, 0], r * 1.1, sleeve, surf, [0, 0, 0], true);
  // Hand (a round mitt; astronauts get a bigger glove with a cuff ring).
  p.e([0, 0, L], glove ? 0.078 : 0.068, hand, glove ? SURF.plastic : SURF.fur);
  if (glove) p.b.part(lathe([[0.062, -0.025], [0.075, -0.02], [0.075, 0.02], [0.062, 0.025]], 14), { p: [0, 0, L * 0.9], r: [Math.PI / 2, 0, 0] }, hand, SURF.gloss);
  return p.build();
}

/**
 * How much bigger than the plain model each species' head is drawn (chunky cartoon proportions, so faces
 * stay readable from the chase camera and in 4-way split screen). The model scales the head pivot by this.
 */
// Identity details seen from both the picker and the chase camera. These
// are merged into the head mesh and move with it, including on lower LODs.
function signature(p: Piece, species: Species): void {
  const cream = '#fff2cf';
  switch (species) {
    case 'chick': // swept feather crest
      p.e([0, 0.539, -0.065], [0.061, 0.048, 0.16], '#ff9c25', SURF.fur, [0.38, 0, 0]);
      p.e([0.052, 0.519, -0.06], [0.044, 0.04, 0.14], '#ffba31', SURF.fur, [0.34, -0.32, 0]);
      break;
    case 'cat': // silk bow at the base of one ear
    case 'elephant': {
      const x = species === 'cat' ? -0.18 : -0.21;
      const y = species === 'cat' ? 0.466 : 0.486;
      for (const side of [-1, 1]) {
        p.e([x + side * 0.058, y - side * 0.013, 0.115], [0.067, 0.061, 0.036], '#ef3971', SURF.matte, [0, 0, -side * 0.35]);
      }
      p.e([x, y, 0.143], [0.034, 0.038, 0.028], '#ffb63a', SURF.gloss);
      break;
    }
    case 'frog':
      p.ep([0.15, 0.326, -0.163], [0.046, 0.036, 0.023], '#317d59', SURF.fur, [0.4, -0.5, 0]);
      p.e([0, 0.32, -0.212], [0.055, 0.041, 0.022], '#b6ec54', SURF.fur);
      break;
    case 'astronaut':
      for (const dx of [-0.043, 0.043]) {
        const arc: V3[] = [];
        for (let j = 0; j <= 8; j++) {
          const a = -2.06 + j * 0.32;
          arc.push([dx, 0.3 + 0.333 * Math.cos(a), 0.333 * Math.sin(a)]);
        }
        p.line(arc, 0.018, dx < 0 ? '#ff6339' : '#248aff', SURF.gloss);
      }
      break;
    case 'robot':
      p.rbox([0, 0.285, -0.215], [0.32, 0.14, 0.026], 0.01, '#192544');
      for (let i = -2; i <= 2; i++) p.rbox([i * 0.051, 0.285, -0.231], [0.029, 0.077, 0.012], 0.005, i < 2 ? '#33e3ce' : '#ffab30', SURF.glow);
      break;
    case 'fox':
      p.ep([0.207, 0.18, 0.167], [0.11, 0.065, 0.057], cream, SURF.fur, [0, 0.5, 0.21]);
      break;
    case 'bear': // vintage rally headset
    case 'rhino': {
      const y = species === 'bear' ? 0.286 : 0.268;
      p.ep([0.322, y, 0], [0.057, 0.11, 0.101], '#26233a', SURF.rubber);
      p.ep([0.359, y, 0], [0.036, 0.088, 0.083], '#ff5834', SURF.gloss);
      p.ep([0.388, y, 0], [0.015, 0.038, 0.038], cream, SURF.gloss);
      break;
    }
    case 'owl':
      p.ep([0.177, 0.44, 0.193], [0.132, 0.036, 0.043], cream, SURF.fur, [0, 0.47, 0.26]);
      break;
    case 'dino':
      p.ep([0.226, 0.28, -0.125], [0.025, 0.049, 0.053], '#207965', SURF.fur, [0, 0.58, 0]);
      break;
  }
}

export const HEAD_SCALE: Record<Species, number> = {
  chick: 1.42, cat: 1.4, frog: 1.32, astronaut: 1.2, robot: 1.24, fox: 1.4, bear: 1.34, dino: 1.34, penguin: 1.4, owl: 1.3, rhino: 1.28, elephant: 1.2,
};

/**
 * Where each species can throw its arms without sticking them into its own head: how high above the shoulder line the raised
 * arm points, and how far to the front (degrees). Wide heads (bear, headsets and all) need a flatter "V"; the elephant
 * raises hers in front of her ears. Measured with the clipping test (motionCheck.ts); change a head, check these.
 */
export const ARM_RAISE: Record<Species, { up: number; front: number }> = {
  chick: { up: 35, front: 20 }, cat: { up: 38, front: 15 }, frog: { up: 30, front: 20 }, astronaut: { up: 33, front: 15 },
  robot: { up: 45, front: 10 }, fox: { up: 33, front: 20 }, bear: { up: 28, front: 20 }, dino: { up: 50, front: 15 },
  penguin: { up: 40, front: 20 }, owl: { up: 35, front: 20 }, rhino: { up: 30, front: 25 }, elephant: { up: 33, front: 48 },
};

/**
 * The head is built once per face pose with identical parts, so vertex N is the same point in every copy.
 * The neutral copy is the mesh; the others are stored as morph targets (differences to neutral), in the order
 * of FACE_POSES (see face.ts and expression.ts).
 */
function buildHead(def: SpeciesBuild, c: Palette, species: Species): THREE.BufferGeometry {
  const spec = def.face(c);
  const make = (f: FacePose): THREE.BufferGeometry => {
    const piece = new Piece();
    def.head(piece, c);
    signature(piece, species);
    addFace(piece, spec, f);
    return piece.build();
  };
  const head = make(NEUTRAL_POSE);
  // Permanent warm crown light and cool bounce under the jaw, baked into
  // the vertex paint. The same colours follow all expression targets.
  const paint = head.getAttribute('color');
  const points = head.getAttribute('position');
  const surf = head.getAttribute('surf');
  for (let i = 0; i < paint.count; i++) {
    if (surf.getZ(i) > 0 || surf.getX(i) < 0.3) continue;
    const u = THREE.MathUtils.clamp((points.getY(i) - 0.04) / 0.53, 0, 1);
    paint.setXYZ(i, paint.getX(i) * (0.7 + 0.38 * u), paint.getY(i) * (0.65 + 0.39 * u),
      paint.getZ(i) * (0.84 + 0.15 * u) + 0.013 * (1 - u));
  }
  const base = head.getAttribute('position');
  const targets = FACE_POSES.map((f) => {
    const g = make(f);
    const pos = g.getAttribute('position');
    if (pos.count !== base.count) throw new Error(`face pose changed the vertex count (${pos.count} vs ${base.count})`);
    const delta = new Float32Array(base.count * 3);
    for (let i = 0; i < delta.length; i++) delta[i] = (pos.array as Float32Array)[i] - (base.array as Float32Array)[i];
    g.dispose();
    return new THREE.Float32BufferAttribute(delta, 3);
  });
  head.morphAttributes.position = targets;
  head.morphTargetsRelative = true;
  // Faces may stick out a little in some poses: keep the culling sphere generous.
  head.computeBoundingSphere();
  if (head.boundingSphere) head.boundingSphere.radius += 0.08;
  return head;
}

export function buildDriverGeometries(look: DriverLook): DriverGeometries {
  const def = SPECIES[look.species];
  const c: Palette = { P: look.primary, S: look.secondary, D: shade(look.primary, 0.68), L: mix(look.primary, '#ffffff', 0.4) };
  const torso = new Piece();
  def.torso(torso, c);
  const a = def.arm(c);
  return { torso: torso.build(), head: buildHead(def, c, look.species), arm: buildArm(a.sleeve, a.hand, a.surf ?? SURF.fur, !!a.glove) };
}

// Unused helper imports kept for quick iteration.
void capsule;
void ({} as Place);
