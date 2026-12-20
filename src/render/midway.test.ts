import { expect, it } from 'vitest';
import * as T from 'three';
import { Midway } from './env/midway';
import { midnightMidway } from '../track/tracks/midnightMidway';
import { Track } from '../sim/track';
import { Flyover } from './fx/intro';

it('keeps the carnival scenery finite and starts the camera above the gallery', () => {
  const track = new Track(midnightMidway);
  const midway = new Midway(track);
  midway.update(37);
  midway.group.updateMatrixWorld();
  let calls = 0;
  midway.group.traverse(o => {
    if (!(o instanceof T.Mesh)) return;
    calls++;
    expect(o.matrixWorld.elements.every(Number.isFinite)).toBe(true);
    expect(o.geometry.attributes.position.array.every(Number.isFinite)).toBe(true);
  });
  expect(calls).toBeGreaterThan(0);
  expect(calls).toBeLessThan(160);
  const cam = new T.PerspectiveCamera();
  const intro = new Flyover();
  intro.start();
  intro.apply(cam,track,0);
  expect(cam.position.y).toBeGreaterThan(50);
});
