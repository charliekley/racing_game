/**
 * The ghost in a time trial: an ordinary kart model, see-through, moved by a recorded run (shared/ghost.ts) instead of
 * the simulation. It touches nothing; it only shows where the fastest run was at this moment.
 */
import * as THREE from 'three';
import type { Ground } from '../sim/ground';
import { cloneKart, createKart, type KartState } from '../sim/kart';
import { GhostTrack, type Ghost } from '../shared/ghost';
import { KartView } from './kartView';

const OPACITY = 0.5;
/** An icy glow, so it stands out on every track and is never mistaken for a real kart. */
const GLOW = new THREE.Color('#4da3e8');
/** Closer than this (m) to a player's kart it fades, so it never hides the road from the driver. */
const FADE_NEAR = 2;
const FADE_FAR = 7;

export class GhostKart {
  readonly view: KartView;
  private readonly track: GhostTrack;
  private readonly state: KartState;
  private prev: KartState;
  private readonly materials: THREE.Material[] = [];

  constructor(private readonly scene: THREE.Scene, readonly ghost: Ghost) {
    this.track = GhostTrack.unpack(ghost.data)!; // (parseGhost checked it)
    const f = this.track.at(0);
    this.state = createKart(f.x, f.z, f.heading, f.y);
    this.prev = cloneKart(this.state);
    this.view = new KartView(scene, '#ffffff', ghost.loadout);
    this.makeSeeThrough();
  }

  /** Own copies of the (shared) kart materials, made transparent. */
  private makeSeeThrough(): void {
    const copies = new Map<THREE.Material, THREE.Material>();
    const copyOf = (m: THREE.Material): THREE.Material => {
      let c = copies.get(m);
      if (!c) {
        c = m.clone();
        c.onBeforeCompile = m.onBeforeCompile; // (clone() leaves these two out, and the detail material needs them)
        c.customProgramCacheKey = m.customProgramCacheKey;
        c.transparent = true;
        if (c instanceof THREE.MeshStandardMaterial) {
          c.emissive.copy(GLOW);
          c.emissiveIntensity = 0.7;
        }
        copies.set(m, c);
        this.materials.push(c);
      }
      return c;
    };
    this.view.hideShadow(this.scene);
    this.view.model.root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.castShadow = false;
      if ((mesh.material as THREE.Material).type.startsWith('Mesh')) mesh.material = Array.isArray(mesh.material) ? mesh.material.map(copyOf) : copyOf(mesh.material);
    });
  }

  /** `near` = the players' karts (for fading). */
  update(time: number, dt: number, ground: Ground, near: readonly { x: number; y: number; z: number }[]): void {
    const f = this.track.at(time);
    const s = this.state;
    this.prev = cloneKart(s);
    s.pos.x = f.x;
    s.pos.y = f.y;
    s.pos.z = f.z;
    if (dt > 0) s.vel.y = (f.y - this.prev.pos.y) / dt;
    s.heading = f.heading;
    s.speed = f.speed;
    s.steer = f.steer;
    s.driftDir = f.driftDir;
    s.driftTier = f.driftTier;
    s.boostTime = f.boosting ? 0.3 : 0;
    s.grounded = f.grounded;
    s.trackIndex = ground.sample(f.x, f.z, s.trackIndex)?.index ?? s.trackIndex;
    this.view.finished = time > this.ghost.time;
    this.view.update(this.prev, s, 1, dt, ground);
    let d = Infinity;
    for (const p of near) d = Math.min(d, Math.hypot(p.x - f.x, p.y - f.y, p.z - f.z));
    const opacity = OPACITY * (0.25 + 0.75 * THREE.MathUtils.smoothstep(d, FADE_NEAR, FADE_FAR));
    for (const m of this.materials) m.opacity = opacity;
  }

  dispose(): void {
    this.view.dispose(this.scene);
    for (const m of this.materials) m.dispose();
  }
}
