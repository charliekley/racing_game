/**
 * The "calmer races" pass after a 12-racer playtest ("the matches are chaos"):
 *   - rarer triple packs, Storm and Hunter in the odds table,
 *   - a field-wide Storm / Hunter cooldown (nobody can roll another one for a while),
 *   - a Peel x3 dragged as a TIGHT cluster that blocks only one hit before breaking apart.
 */
import { describe, expect, it } from 'vitest';
import { Buttons, type ControlInput } from '../../shared/protocol';
import { meadowRing } from '../../track/tracks/_meadowRing';
import { ITEMS, SIM_DT } from '../config';
import { createKart, type KartState } from '../kart';
import { Track } from '../track';
import { ItemSystem, type ItemEvent } from './items';
import { ITEM_PICKS, ITEM_TABLE, rollPick, seededRng, type ItemPick } from './odds';
import type { HeldItem } from './types';

const track = new Track(meadowRing);
const NONE: ControlInput = { steer: 0, buttons: 0 };
const ITEM_DOWN: ControlInput = { steer: 0, buttons: Buttons.ITEM };

function kartAt(s: number, lateral = 0): KartState {
  const p = track.pointAt(s, lateral);
  const k = createKart(p.x, p.z, p.heading, p.y);
  k.trackIndex = p.index;
  return k;
}

/** `karts[i]` is slot i; the standings are 0, 1, 2 ... (slot 0 leads). */
function setup(karts: KartState[], rng: () => number = seededRng(5)) {
  const slots = karts.map((_, i) => i);
  const items = new ItemSystem(track, rng, slots);
  const map = new Map(karts.map((k, i) => [i, k] as const));
  const inputs = new Map<number, ControlInput>(slots.map((i) => [i, NONE]));
  const events: ItemEvent[] = [];
  const tick = (n = 1) => {
    for (let i = 0; i < n; i++) events.push(...items.tick(map, inputs, slots, new Set()));
  };
  const give = (slot: number, item: HeldItem) => {
    items.states.get(slot)!.held = { ...item };
  };
  /** Spin the roulette of `slot` to the end and return what it gave (then empty its hands again). */
  const roll = (slot: number) => {
    const st = items.states.get(slot)!;
    st.held = null;
    st.roulette = SIM_DT / 2;
    tick(1);
    const got = st.held as HeldItem | null;
    st.held = null;
    return got;
  };
  return { items, karts: map, inputs, events, tick, give, roll };
}

const cell = (place: number, pick: ItemPick) => ITEM_TABLE[place - 1][ITEM_PICKS.indexOf(pick)];
/** Twelve karts far off to the side of the road (no item box in reach), in a column. */
const field = () => Array.from({ length: 12 }, (_, i) => kartAt(300 - i * 12, 40));

describe('calmer odds', () => {
  it('triple packs are much rarer: on average under 16 % of a row (was about 27 %)', () => {
    const triples = ITEM_TABLE.map((_, i) => cell(i + 1, 'slick3') + cell(i + 1, 'ricochet3') + cell(i + 1, 'dash3'));
    expect(triples.reduce((a, b) => a + b, 0) / triples.length).toBeLessThan(16);
    for (let p = 1; p <= 12; p++) expect(cell(p, 'slick3')).toBeLessThanOrEqual(4);
    for (let p = 1; p <= 12; p++) expect(cell(p, 'ricochet3')).toBeLessThanOrEqual(8);
    for (let p = 1; p <= 12; p++) expect(cell(p, 'dash3')).toBeLessThanOrEqual(22);
  });

  it('Storm and Hunter are rarer (Storm at most 9 %, Hunter at most 4 %)', () => {
    for (let p = 1; p <= 12; p++) {
      expect(cell(p, 'storm')).toBeLessThanOrEqual(9);
      expect(cell(p, 'hunter')).toBeLessThanOrEqual(4);
    }
  });

  it('a banned pick never comes out and the rest still do', () => {
    const r = seededRng(3);
    const seen = new Set<ItemPick>();
    for (let i = 0; i < 5000; i++) seen.add(rollPick(12, 12, r, new Set<ItemPick>(['storm'])));
    expect(seen.has('storm')).toBe(false);
    expect(seen.has('rocket') && seen.has('nova')).toBe(true);
  });
});

describe('Storm / Hunter cooldown (field-wide, deterministic)', () => {
  // Last of 12 reads the last row: dash 6, dash3 10, nova 33, storm 9, rocket 42. 0.53 * 100 = 53 lands on Storm.
  it('after a Storm is rolled nobody gets another for ITEMS.stormCooldown seconds', () => {
    const sim = setup(field(), () => 0.53);
    expect(sim.roll(11)?.id).toBe('storm');
    expect(sim.items.stormCooldown).toBeCloseTo(ITEMS.stormCooldown, 5);
    expect(ITEMS.stormCooldown).toBeGreaterThanOrEqual(25);
    expect(ITEMS.stormCooldown).toBeLessThanOrEqual(30);
    // Anybody, any time during the cooldown: no Storm (the same random number now lands on Nova).
    for (const slot of [11, 10, 9]) expect(sim.roll(slot)?.id).not.toBe('storm');
    sim.tick(Math.round((ITEMS.stormCooldown - 1) / SIM_DT));
    expect(sim.roll(11)?.id).not.toBe('storm');
    sim.tick(Math.round(1.5 / SIM_DT));
    expect(sim.items.stormCooldown).toBe(0);
    expect(sim.roll(11)?.id).toBe('storm');
  });

  it('firing a Storm (e.g. one held for a while) starts the cooldown again', () => {
    const sim = setup(field(), () => 0.53);
    sim.give(11, { id: 'storm', count: 1 });
    sim.inputs.set(11, ITEM_DOWN);
    sim.tick(2);
    sim.inputs.set(11, NONE);
    sim.tick(1);
    expect(sim.events.some((e) => e.kind === 'itemUse' && e.id === 'storm')).toBe(true);
    expect(sim.items.stormCooldown).toBeGreaterThan(ITEMS.stormCooldown - 0.2);
    expect(sim.roll(10)?.id).not.toBe('storm');
  });

  // 8th of 12: rico3 2, seeker 16, dash 26, dash3 20, nova 16, jumble 10, hunter 4, rocket 6. 0.92 lands on Hunter.
  it('after a Hunter is rolled nobody gets another for ITEMS.hunterCooldown seconds', () => {
    const sim = setup(field(), () => 0.92);
    expect(sim.roll(7)?.id).toBe('hunter');
    expect(ITEMS.hunterCooldown).toBeGreaterThanOrEqual(18);
    expect(sim.roll(7)?.id).not.toBe('hunter');
    sim.tick(Math.round((ITEMS.hunterCooldown + 0.5) / SIM_DT));
    expect(sim.roll(7)?.id).toBe('hunter');
  });

  it('is deterministic: the same seed gives the same items', () => {
    const run = () => {
      const sim = setup(field(), seededRng(11));
      const out: string[] = [];
      for (let i = 0; i < 200; i++) {
        out.push(sim.roll(8 + (i % 4))?.id ?? '-');
        sim.tick(30);
      }
      return out;
    };
    const a = run();
    expect(a).toEqual(run());
    // Storms come out, but never two within the cooldown (each roll above is 31 ticks apart).
    const storms = a.map((id, i) => (id === 'storm' ? i : -1)).filter((i) => i >= 0);
    for (let i = 1; i < storms.length; i++) expect((storms[i] - storms[i - 1]) * 31 * SIM_DT).toBeGreaterThanOrEqual(ITEMS.stormCooldown - 1e-6);
  });
});

describe('Peel x3 held behind the kart', () => {
  it('sits in a tight cluster right behind the kart (all within 2 m), not a long line', () => {
    const sim = setup([kartAt(300), kartAt(200)]);
    sim.give(0, { id: 'slick', count: 3, pack: true });
    sim.inputs.set(0, ITEM_DOWN);
    sim.tick(Math.ceil((ITEMS.tapSeconds + 0.1) / SIM_DT));
    const k = sim.karts.get(0)!;
    const peels = sim.items.entityList.filter((e) => e.kind === 'slick' && e.trailing);
    expect(peels.length).toBe(3);
    for (const a of peels) {
      const d = Math.hypot(a.x - k.pos.x, a.z - k.pos.z);
      expect(d).toBeGreaterThan(ITEMS.trailDistance - 0.1);
      expect(d).toBeLessThan(ITEMS.trailDistance + 1.3);
      // Behind the kart, not beside or in front of it.
      const along = (a.x - k.pos.x) * Math.sin(k.heading) + (a.z - k.pos.z) * Math.cos(k.heading);
      expect(along).toBeLessThan(-ITEMS.trailDistance + 0.1);
      for (const b of peels) expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeLessThanOrEqual(2);
    }
  });

  it('blocks only ONE shot: then the pack breaks apart and its other peels are left on the road', () => {
    const sim = setup([kartAt(100), kartAt(80)]);
    sim.give(0, { id: 'slick', count: 3, pack: true });
    sim.give(1, { id: 'ricochet', count: 1 });
    sim.inputs.set(0, ITEM_DOWN);
    sim.tick(Math.round(0.4 / SIM_DT));
    expect(sim.items.entityList.filter((e) => e.trailing).length).toBe(3);
    sim.inputs.set(1, ITEM_DOWN);
    sim.tick(3);
    sim.inputs.set(1, NONE);
    sim.tick(40);
    const k = sim.karts.get(0)!;
    expect(k.spinTime).toBe(0); // that one was blocked
    expect(sim.items.states.get(0)!.held).toBeNull(); // ... and the pack is gone from the hands
    const left = sim.items.entityList.filter((e) => e.kind === 'slick');
    expect(left.length).toBe(2); // the other two lie on the road
    expect(left.every((e) => !e.trailing)).toBe(true);
  });
});
