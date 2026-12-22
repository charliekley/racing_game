import { describe, expect, it } from 'vitest';
import { TrackVote } from './trackVote';

describe('track vote', () => {
  it('offers three different tracks, unplayed ones first, never the last one', () => {
    for (let i = 0; i < 50; i++) {
      const v = new TrackVote(10, [0, 1, 2, 3, 4, 5, 6]);
      expect([...v.options]).toEqual([7, 8, 9]);
      const w = new TrackVote(4, [3, 2, 1, 0]);
      expect([...w.options]).toEqual([1, 2, 3]);
    }
  });

  it('counts one vote each, for offered tracks only', () => {
    const v = new TrackVote(4, [0]);
    expect(v.vote(0, 0)).toBe(false);
    expect(v.vote(0, 2)).toBe(true);
    expect(v.vote(0, 3)).toBe(false);
    expect(v.complete([0, 1])).toBe(false);
    v.vote(1, 3);
    expect(v.complete([0, 1])).toBe(true);
  });

  it('draws the winner from the votes', () => {
    let r = 0;
    const v = new TrackVote(4, [0], () => r);
    v.vote(0, 1);
    v.vote(1, 3);
    v.vote(2, 3);
    expect(v.draw()).toBe(1);
    r = 0.34;
    expect(v.draw()).toBe(3);
    r = 0.999;
    expect(v.draw()).toBe(3);
    expect(new TrackVote(4, [0], () => 0.5).draw()).toBe(2); // nobody voted: any of the options
  });
});
