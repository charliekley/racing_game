/** Sip Kart: the Cheers item, and the race not waiting for a player whose phone is gone. */
import { expect, it } from 'vitest';
import { Buttons, NEUTRAL_INPUT } from '../../shared/protocol';
import { emberPeaks } from '../../track/tracks/emberPeaks';
import { ITEMS } from '../config';
import { Track } from '../track';
import { World } from '../world';

function racing(humans: number[] = [0, 1]) {
  const track = new Track(emberPeaks);
  const world = new World(track, track);
  world.startRace([0, 1, 4, 5], 3, undefined, { humans });
  for (let i = 0; i < 200; i++) world.tick(() => NEUTRAL_INPUT); // past the countdown
  return world;
}

it('makes everybody else sip, slowed down, for sipSeconds', () => {
  const world = racing();
  world.items!.states.get(0)!.held = { id: 'cheers', count: 1 };
  const press = (slot: number) => (slot === 0 ? { ...NEUTRAL_INPUT, buttons: Buttons.ITEM } : NEUTRAL_INPUT);
  const events = world.tick(press);
  expect(events.filter((e) => e.kind === 'sip').map((e) => (e as { slot: number }).slot).sort()).toEqual([1, 4, 5]);
  expect(world.karts.get(0)!.sipTime).toBe(0);
  expect(world.karts.get(1)!.sipTime).toBeGreaterThan(ITEMS.sipSeconds - 0.1);
  for (let i = 0; i < ITEMS.sipSeconds * 60 + 2; i++) world.tick(() => NEUTRAL_INPUT);
  expect(world.karts.get(1)!.sipTime).toBe(0);
});

it('is never in a box without the house rule, and only for people with it', () => {
  for (const on of [false, true]) {
    const world = racing();
    const items = world.items!;
    if (on) items.cheersFor = new Set([0, 1]);
    const got = new Map<number, number>();
    for (let round = 0; round < 60; round++) {
      for (const slot of [0, 4]) Object.assign(items.states.get(slot)!, { held: null, roulette: 0.01 });
      (items as unknown as { cheersCooldown: number }).cheersCooldown = 0;
      world.tick(() => NEUTRAL_INPUT);
      for (const slot of [0, 4]) if (items.states.get(slot)!.held?.id === 'cheers') got.set(slot, (got.get(slot) ?? 0) + 1);
    }
    expect(got.has(4)).toBe(false);
    expect(got.has(0)).toBe(on);
  }
});

it('ends the race without waiting for a player whose phone is gone', () => {
  const world = racing();
  const race = world.race!;
  race.racers.get(0)!.finished = true;
  world.tick(() => NEUTRAL_INPUT);
  expect(race.phase).toBe('racing'); // player 1 is still driving
  race.away.add(1);
  world.tick(() => NEUTRAL_INPUT);
  expect(race.phase).toBe('done');
});
