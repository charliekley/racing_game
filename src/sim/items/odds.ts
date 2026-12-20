/**
 * Which item an item box gives you, depending on your race position.
 *
 * Idea ("rubber banding"): whoever is in front mostly gets defensive items (peels, decoys, single shots) and
 * never anything powerful; whoever is behind gets the strong stuff (Dash packs, Nova, Rocket, Storm) to catch up.
 *
 * The odds are written as a TABLE for a field of 12: one row per place, one column per pick, every row adding up
 * to 100 (percent). Smaller fields (2 to 11 racers) read the same table by FRACTION of the field: the leader
 * always reads row 1, last place always row 12, and a place in between reads a blend of the two rows around it.
 * So "last of 4" gets what "last of 12" gets, and 2nd of 4 gets a mix of places 8 and 9 of the table.
 * Pure functions: deterministic given the random-number source.
 */
import type { HeldItem } from './types';

/** What can come out of a box. The `...3` picks are triple packs (3 charges). */
export type ItemPick =
  | 'slick'
  | 'slick3'
  | 'decoy'
  | 'ricochet'
  | 'ricochet3'
  | 'seeker'
  | 'dash'
  | 'dash3'
  | 'nova'
  | 'jumble'
  | 'hunter'
  | 'storm'
  | 'rocket';
export const ITEM_PICKS: readonly ItemPick[] = [
  'slick', 'slick3', 'decoy', 'ricochet', 'ricochet3', 'seeker', 'dash', 'dash3', 'nova', 'jumble', 'hunter', 'storm', 'rocket',
];

type Weights = Record<ItemPick, number>;

/**
 * THE TABLE: percent chance of each pick for each place of a 12-racer field (row 0 = 1st place ... row 11 = 12th).
 * Columns follow ITEM_PICKS:
 *
 *   peel  peel3 decoy  rico rico3 seeker  dash dash3  nova jumble hunter storm rocket
 *
 * Shape, in words:
 *   - Peel, Peel x3, Decoy and the single Ricochet are for the front (1st-4th) and fade out by about 6th;
 *   - Seeker (homing) and Ricochet x3 fill 2nd-7th;
 *   - Dash (single) lives in the middle, Dash x3 grows through the back half and peaks around 8th-9th;
 *   - Jumble 4th-9th and the rare Hunter 4th-8th (never the leader);
 *   - Nova from 7th, Rocket from 8th rising toward last, Storm only 9th-12th rising toward last.
 *
 * Calmer races (playtest: "the matches are chaos"): the triple packs (Peel x3, Ricochet x3, Dash x3) are about
 * 40-50% rarer than before, their share went to the single Peel / Ricochet / Dash (and Seeker / Nova at the back);
 * the Storm (max 9%, was 14%) and the Hunter (max 4%, was 6%) are rarer too. On top of the table, ItemSystem keeps a
 * field-wide cooldown: after somebody rolls (or fires) a Storm nobody can roll another for ITEMS.stormCooldown
 * seconds, likewise the Hunter (ITEMS.hunterCooldown); see `rollPick`'s `banned`.
 */
export const ITEM_TABLE: readonly (readonly number[])[] = [
  //  peel peel3 decoy rico rico3 seeker dash dash3 nova jumble hunter storm rocket
  [34, 4, 22, 30, 2, 0, 8, 0, 0, 0, 0, 0, 0], //  1st: only defensive stuff
  [26, 4, 18, 24, 4, 10, 13, 1, 0, 0, 0, 0, 0], //  2nd
  [20, 4, 12, 23, 7, 16, 16, 2, 0, 0, 0, 0, 0], //  3rd
  [13, 3, 8, 18, 8, 23, 19, 3, 0, 4, 1, 0, 0], //  4th: first Jumble and Hunter
  [6, 2, 4, 13, 8, 25, 25, 7, 0, 8, 2, 0, 0], //  5th
  [2, 1, 2, 8, 7, 27, 29, 11, 0, 10, 3, 0, 0], //  6th
  [1, 0, 1, 4, 5, 22, 31, 16, 6, 10, 4, 0, 0], //  7th: Nova starts, single Dash peaks
  [0, 0, 0, 0, 2, 16, 26, 20, 16, 10, 4, 0, 6], //  8th: Rocket starts
  [0, 0, 0, 0, 1, 10, 20, 22, 24, 8, 1, 2, 12], //  9th: Storm starts, Dash x3 peaks
  [0, 0, 0, 0, 0, 6, 14, 20, 29, 4, 0, 5, 22], // 10th
  [0, 0, 0, 0, 0, 4, 9, 14, 31, 0, 0, 8, 34], // 11th
  [0, 0, 0, 0, 0, 0, 6, 10, 33, 0, 0, 9, 42], // 12th: Rocket, Nova and (rarer) Storm
];

/** The picks that only make sense when somebody is ahead of you (a lone leader never gets them). */
const NEEDS_SOMEONE_AHEAD: readonly ItemPick[] = ['seeker', 'jumble', 'hunter', 'storm', 'rocket'];

/**
 * Weights (percent, adding up to 100) for `position` (1-based; may be fractional) out of `racers`.
 * A lone racer gets the middle of the table.
 */
export function itemWeights(position: number, racers: number): Weights {
  // Where in the table: 0 = first row ... 11 = last row.
  const f = racers <= 1 ? 0.5 : Math.min(1, Math.max(0, (position - 1) / (racers - 1)));
  const x = f * (ITEM_TABLE.length - 1);
  const lo = Math.floor(x);
  const hi = Math.min(ITEM_TABLE.length - 1, lo + 1);
  const t = x - lo;
  const out = {} as Weights;
  ITEM_PICKS.forEach((k, c) => (out[k] = ITEM_TABLE[lo][c] + (ITEM_TABLE[hi][c] - ITEM_TABLE[lo][c]) * t));
  // Nobody ahead of you (1st place, or a lone racer in the lead): the targeting items are pointless; share their odds out.
  if (position <= 1) {
    for (const k of NEEDS_SOMEONE_AHEAD) out[k] = 0;
    const total = ITEM_PICKS.reduce((a, k) => a + out[k], 0);
    for (const k of ITEM_PICKS) out[k] = (out[k] * 100) / total;
  }
  return out;
}

/**
 * Choose an item. `rnd` returns a number in [0, 1) (Math.random, or a seeded generator).
 * `banned` picks are skipped (their share is spread over the rest); used for the Storm / Hunter cooldowns.
 */
export function rollPick(position: number, racers: number, rnd: () => number, banned?: ReadonlySet<ItemPick>): ItemPick {
  const w = itemWeights(position, racers);
  if (banned?.size) {
    for (const k of banned) w[k] = 0;
    // Never ban everything (cannot happen with the real table, but stay safe): fall back to the unbanned weights.
    if (ITEM_PICKS.reduce((a, k) => a + w[k], 0) <= 0) return rollPick(position, racers, rnd);
  }
  const total = ITEM_PICKS.reduce((a, k) => a + w[k], 0);
  let r = rnd() * total;
  for (const k of ITEM_PICKS) {
    r -= w[k];
    if (r < 0) return k;
  }
  return ITEM_PICKS[ITEM_PICKS.length - 1];
}

export function pickToItem(pick: ItemPick): HeldItem {
  if (pick === 'dash3') return { id: 'dash', count: 3 };
  if (pick === 'slick3') return { id: 'slick', count: 3, pack: true };
  if (pick === 'ricochet3') return { id: 'ricochet', count: 3, pack: true };
  return { id: pick, count: 1 };
}

export function rollItem(position: number, racers: number, rnd: () => number, banned?: ReadonlySet<ItemPick>): HeldItem {
  return pickToItem(rollPick(position, racers, rnd, banned));
}

/** Small fast seeded random generator (mulberry32): same seed -> same sequence. */
export function seededRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
