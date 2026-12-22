import { expect, it } from 'vitest';
import { Series } from '../host/series';
import { TRACKS } from '../track';
import { CUPS, cupLength, cupOrder, sanitizeCup } from './cups';

const names = TRACKS.map((t) => t.name);

it('every named cup plays four existing, different tracks', () => {
  for (const cup of CUPS) {
    if (!Array.isArray(cup.tracks)) continue;
    const order = cupOrder(cup, names);
    expect(order.map((i) => names[i])).toEqual(cup.tracks);
    expect(new Set(order).size).toBe(4);
  }
});

it('every track is in at least one named cup', () => {
  const used = new Set(CUPS.flatMap((c) => (Array.isArray(c.tracks) ? [...c.tracks] : [])));
  expect(names.filter((n) => !used.has(n))).toEqual([]);
});

it('a random cup has four different tracks, and the length matches', () => {
  const random = CUPS.find((c) => c.tracks === 'random')!;
  for (let i = 0; i < 50; i++) expect(new Set(cupOrder(random, names)).size).toBe(4);
  for (const c of CUPS) expect(cupOrder(c, names).length).toBe(cupLength(c, names.length));
});

it('a Grand Prix follows its cup and then ends', () => {
  const s = new Series('gp', 10, 0, [7, 1, 8, 6]);
  const seen = [s.trackIndex];
  for (let i = 0; i < 4; i++) {
    s.recordRace([{ slot: 0, place: 1, human: true }, { slot: 1, place: 2, human: false }]);
    if (s.advance()) seen.push(s.trackIndex);
  }
  expect(seen).toEqual([7, 1, 8, 6]);
  expect(s.stage).toBe('over');
  expect(s.raceTotal).toBe(4);
});

it('rejects cups that do not exist', () => {
  expect([0, CUPS.length, -1, 1.5, '1', null].map(sanitizeCup)).toEqual([0, null, null, null, null, null]);
});
