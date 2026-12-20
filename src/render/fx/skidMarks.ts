/**
 * Skid marks: dark ribbons the tyres leave on the road while drifting.
 *
 * One mesh holds a fixed pool of quads (a ring buffer). Each quad is one short
 * piece of a tyre track. Every vertex remembers the time it was laid down, and
 * the shader fades the mark out from that age, so the CPU never has to touch
 * old marks again (cheap: one draw call, no per-frame work except new quads).
 */
import * as THREE from 'three';

const LIFE = 7; // seconds until a mark has fully faded
const HALF_WIDTH = 0.13; // half the tyre width (m)

const VERT = /* glsl */ `
  attribute float aBirth;
  attribute vec2 aTread; // lateral position, charge tier
  varying vec3 vTread;
  uniform float uNow;
  varying float vAlpha;
  void main() {
    float age = uNow - aBirth;
    vTread = vec3(aTread, age);
    vAlpha = clamp(1.0 - age / ${LIFE.toFixed(1)}, 0.0, 1.0) * step(0.0, age);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;
const FRAG = /* glsl */ `
  varying float vAlpha;
  varying vec3 vTread;
  void main() {
    if (vAlpha <= 0.0) discard;
    float d = abs(vTread.x);
    // Hot rubber carries the spark colour, then cools to a twin-grooved print.
    float heat = step(0.5, vTread.y) * (1.0 - smoothstep(0.0, 0.34, vTread.z));
    vec3 hot = mix(vec3(0.055, 0.86, 2.5), vec3(2.7, 0.52, 0.035), step(1.5, vTread.y));
    float groove = smoothstep(0.035, 0.13, abs(d - 0.54));
    float opacity = (1.0 - smoothstep(0.76, 1.0, d)) * (0.36 + 0.24 * groove + 0.32 * heat);
    vec3 ink = mix(vec3(0.014, 0.017, 0.024), hot, heat * (1.0 - 0.6 * d));
    gl_FragColor = vec4(ink, opacity * vAlpha);
    #include <colorspace_fragment>
  }
`;

export class SkidMarks {
  readonly mesh: THREE.Mesh;
  private readonly cap: number;
  private active: number;
  private readonly pos: Float32Array;
  private readonly tread: Float32Array;
  private readonly birth: Float32Array;
  private readonly geo = new THREE.BufferGeometry();
  private readonly mat: THREE.ShaderMaterial;
  private next = 0;

  /** @param capacity how many quads (track pieces) the pool holds */
  constructor(scene: THREE.Scene, capacity: number) {
    this.cap = capacity;
    this.active = capacity;
    this.pos = new Float32Array(capacity * 4 * 3);
    this.tread = new Float32Array(capacity * 8);
    this.birth = new Float32Array(capacity * 4).fill(-1e6); // "born long ago" = invisible
    const index = new Uint16Array(capacity * 6);
    for (let q = 0; q < capacity; q++) {
      const v = q * 4;
      // Upward winding for both forward and reverse travel.
      index.set([v, v + 2, v + 1, v + 2, v + 3, v + 1], q * 6);
    }
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('aTread', new THREE.BufferAttribute(this.tread, 2).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('aBirth', new THREE.BufferAttribute(this.birth, 1).setUsage(THREE.DynamicDrawUsage));
    this.geo.setIndex(new THREE.BufferAttribute(index, 1));
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uNow: { value: 0 } },
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: false,
      // Pull the ribbon slightly toward the camera so it never z-fights with the road.
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    });
    this.mesh = new THREE.Mesh(this.geo, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
    scene.add(this.mesh);
  }

  /** Use only the first `n` quads (lower quality = shorter-lived marks). */
  setCapacity(n: number): void {
    this.active = Math.max(8, Math.min(this.cap, n));
    this.next %= this.active;
    this.geo.setDrawRange(0, this.active * 6);
  }

  /**
   * Lay one piece of track from (x0,y0,z0) to (x1,y1,z1) at time `now`.
   * Four corners are written straight into the pool arrays.
   */
  addSegment(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, now: number, tier = 0): void {
    const dx = x1 - x0;
    const dz = z1 - z0;
    const len = Math.hypot(dx, dz);
    if (len < 1e-4) return;
    const px = (-dz / len) * HALF_WIDTH; // sideways, perpendicular to the direction of travel
    const pz = (dx / len) * HALF_WIDTH;
    const q = this.next;
    this.next = (this.next + 1) % this.active;
    const k = q * 12;
    const p = this.pos;
    p[k] = x0 + px; p[k + 1] = y0; p[k + 2] = z0 + pz;
    p[k + 3] = x0 - px; p[k + 4] = y0; p[k + 5] = z0 - pz;
    p[k + 6] = x1 + px; p[k + 7] = y1; p[k + 8] = z1 + pz;
    p[k + 9] = x1 - px; p[k + 10] = y1; p[k + 11] = z1 - pz;
    const b = q * 4;
    for (let i = b; i < b + 4; i++) {
      this.tread[i * 2] = i % 2 ? 1 : -1;
      this.tread[i * 2 + 1] = tier;
    }
    (this.geo.getAttribute('aTread') as THREE.BufferAttribute).needsUpdate = true;
    this.birth[b] = this.birth[b + 1] = this.birth[b + 2] = this.birth[b + 3] = now;
    (this.geo.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    (this.geo.getAttribute('aBirth') as THREE.BufferAttribute).needsUpdate = true;
  }

  update(now: number): void {
    this.mat.uniforms.uNow.value = now;
  }

  clear(): void {
    this.birth.fill(-1e6);
    (this.geo.getAttribute('aBirth') as THREE.BufferAttribute).needsUpdate = true;
  }

  dispose(scene: THREE.Scene): void {
    scene.remove(this.mesh);
    this.geo.dispose();
    this.mat.dispose();
  }
}
