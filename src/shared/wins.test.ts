import { describe, expect, it } from 'vitest';
import { WinTally } from './wins';

describe('WinTally across a reload', () => {
  it('comes back from its saved entries and skips damaged ones', () => {
    const a = new WinTally();
    a.record('phone:x');
    a.record('phone:x');
    const b = new WinTally();
    b.restore([...(JSON.parse(JSON.stringify(a.entries())) as unknown[]), ['bad', 'three'], 7, null]);
    expect(b.get('phone:x')).toBe(2);
    expect(b.entries()).toHaveLength(1);
    b.restore('nonsense');
    expect(b.entries()).toHaveLength(1);
  });
});
