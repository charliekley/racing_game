import { expect, it } from 'vitest';
import { TRACKS } from './index';
import { Track } from '../sim/track';
import { addCourseGates } from '../render/env/courseGates';
import { ChunkBatch, LodBatch } from '../render/env/batch';

it.each(TRACKS)('keeps pickups separated and on-course on $name', def => {
  const t = new Track(def);
  const rows = [...new Set(t.itemBoxes.map(b => b.s))];
  for (const [i, s] of rows.entries()) {
    for (const other of rows.slice(i + 1)) expect(Math.abs(t.deltaS(s, other))).toBeGreaterThanOrEqual(32);
  }
  for (const pad of t.boostPads) expect(t.inGap((pad.s0 + pad.s1) / 2)).toBe(false);
});

it.each(TRACKS.slice(0, 4))('builds finite sector geometry for $name', def => {
  const solid = new ChunkBatch(), glow = new ChunkBatch(), cloth = new ChunkBatch();
  addCourseGates(new Track(def), { solid, glow, cloth, lod: new LodBatch(), banners: new ChunkBatch() });
  for (const batch of [solid, glow, cloth]) {
    expect(batch.triangles).toBeGreaterThan(0);
    for (const chunk of batch.chunks.values()) expect(chunk.pos.every(Number.isFinite)).toBe(true);
  }
});
