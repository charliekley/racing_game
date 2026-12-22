/**
 * Grand Prix cups: which tracks a Grand Prix plays. Shared, because the phone shows the list and the host runs it.
 * Tracks are named (not numbered), so adding or reordering tracks never changes a cup by accident.
 */
export interface Cup {
  name: string;
  /** Track names in race order; 'random' = 4 different tracks drawn at the start; 'all' = every track. */
  tracks: readonly string[] | 'random' | 'all';
}

export const CUPS: readonly Cup[] = [
  { name: 'Classic Cup', tracks: ['Ember Peaks', 'Dockside Loop', 'Cloud Garden', 'Switchback Summit'] },
  { name: 'Wild Cup', tracks: ['Autumn Speedway', 'Cloud Garden', 'Mushroom Valley', 'Dino Park'] },
  { name: 'Neon Cup', tracks: ['Palm Plaza', 'Dockside Loop', 'Midnight Midway', 'Rainbow Route'] },
  { name: 'Random Cup', tracks: 'random' },
  { name: 'All tracks', tracks: 'all' },
];
export const RANDOM_CUP_RACES = 4;

/** How many races a cup has. */
export function cupLength(cup: Cup, trackCount: number): number {
  return cup.tracks === 'all' ? trackCount : cup.tracks === 'random' ? Math.min(RANDOM_CUP_RACES, trackCount) : cup.tracks.length;
}

/** The track indices of a cup, in race order. `names` = all track names in list order. */
export function cupOrder(cup: Cup, names: readonly string[], random: () => number = Math.random): number[] {
  const all = names.map((_, i) => i);
  if (cup.tracks === 'all') return all;
  if (cup.tracks === 'random') {
    // Fisher-Yates shuffle: swap each place with a random earlier one, so every order is equally likely.
    for (let i = all.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [all[i], all[j]] = [all[j], all[i]];
    }
    return all.slice(0, RANDOM_CUP_RACES);
  }
  const order = cup.tracks.map((n) => names.indexOf(n)).filter((i) => i >= 0);
  return order.length ? order : all;
}

/** Anything from the network / storage -> a valid index into CUPS, or null. */
export function sanitizeCup(x: unknown): number | null {
  return typeof x === 'number' && Number.isInteger(x) && x >= 0 && x < CUPS.length ? x : null;
}
