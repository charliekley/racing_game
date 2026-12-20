import * as THREE from 'three';
import { expect, it } from 'vitest';
import { Suspension } from './ride';
import { ChaseCamera, newCameraState } from './chaseCamera';
import { SkidMarks } from './fx/skidMarks';

it('keeps the chassis and driver in phase through a 100 ms hitch', () => {
  for (const [k, c] of [[260, 14], [220, 16]]) {
    const a = new Suspension(k, c), b = new Suspension(k, c);
    a.velocity = b.velocity = -4;
    a.advance(0.1);
    for (let i = 0; i < 12; i++) b.advance(1 / 120);
    expect(a.height).toBeCloseTo(b.height, 10);
    expect(a.velocity).toBeCloseTo(b.velocity, 10);
  }
});

it('keeps the camera at the same distance on a constant-speed straight', () => {
  const follow = (hz: number) => {
    const cam = new ChaseCamera();
    const state = newCameraState();
    for (let i = 0; i <= hz; i++) {
      cam.update({ x: 0, y: 0, z: 28 * i / hz, speed: 28, heading: 0, yawRate: 0 }, 1 / hz, state);
    }
    return cam.camera.position.z;
  };
  expect(follow(30)).toBeCloseTo(follow(144), 7);
});

it('wound tyre ribbons face up on a climb in both directions', () => {
  const scene = new THREE.Scene();
  const marks = new SkidMarks(scene, 48);
  marks.setCapacity(12);
  for (const sign of [-1, 1]) {
    marks.addSegment(0, 1, 0, 0, 1.2, sign, 0, 2);
  }
  const g = marks.mesh.geometry;
  expect(g.drawRange.count).toBe(72);
  for (let i = 0; i < 12; i += 3) {
    const [a, b, c] = [0, 1, 2].map(j => new THREE.Vector3().fromBufferAttribute(g.attributes.position, g.index!.getX(i + j)));
    expect(b.sub(a).cross(c.sub(a)).y).toBeGreaterThan(0);
  }
  marks.dispose(scene);
});
