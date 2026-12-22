import { describe, expect, it } from 'vitest';
import type { WorldEvent } from '../sim/world';
import { SeriesStats } from './awards';

const times = (n: number, e: WorldEvent): WorldEvent[] => Array.from({ length: n }, () => e);

describe('series awards', () => {
  it('gives each person at most one title, for what they did most', () => {
    const s = new SeriesStats();
    s.record([
      ...times(4, { kind: 'hit', slot: 1, by: 'ricochet', attacker: 0 }),
      ...times(9, { kind: 'miniTurbo', slot: 0, tier: 1 } as WorldEvent),
      ...times(6, { kind: 'miniTurbo', slot: 1, tier: 1 } as WorldEvent),
    ]);
    expect(s.awards([0, 1])).toEqual([
      { title: 'Best aim', slot: 0, detail: '4 hits' },
      { title: 'Magnet for trouble', slot: 1, detail: '4 hits taken' },
    ]);
  });

  it('does not count hitting yourself, bots, or next to nothing', () => {
    const s = new SeriesStats();
    s.record(times(2, { kind: 'hit', slot: 0, by: 'slick', attacker: 0 }));
    s.record(times(9, { kind: 'respawn', slot: 7 }));
    s.record(times(1, { kind: 'respawn', slot: 1 }));
    expect(s.awards([0, 1])).toEqual([]);
  });

  it('forgets a player who left', () => {
    const s = new SeriesStats();
    s.record(times(3, { kind: 'respawn', slot: 1 }));
    s.drop(1);
    expect(s.awards([0, 1])).toEqual([]);
  });
});
