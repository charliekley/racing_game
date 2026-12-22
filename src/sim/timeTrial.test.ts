import { expect, it } from 'vitest';
import { TRACKS } from '../track';
import { NEUTRAL_INPUT, Buttons } from '../shared/protocol';
import { Track } from './track';
import { World } from './world';

function world(slots: number[]) {
  const track = new Track(TRACKS[0]);
  const w = new World(track, track);
  w.startRace(slots, 3, undefined, { timeTrial: true, humans: slots });
  return w;
}

it('starts everybody level, with three Dashes and no item boxes', () => {
  const w = world([0, 1, 2, 3]);
  expect(w.items!.boxes).toHaveLength(0);
  expect(w.items!.displayFor(2)).toEqual({ kind: 'item', id: 'dash', count: 3 });
  const s = [...w.karts.values()].map((k) => (w.track!.project(k.pos.x, k.pos.z).s));
  expect(Math.max(...s) - Math.min(...s)).toBeLessThan(0.6);
});

it('lets karts drive through each other', () => {
  const w = world([0, 1]);
  const [a, b] = [...w.karts.values()];
  while (w.race!.phase === 'countdown') w.tick(() => NEUTRAL_INPUT);
  b.pos = { ...a.pos };
  for (let i = 0; i < 30; i++) w.tick(() => ({ ...NEUTRAL_INPUT, buttons: Buttons.GAS }));
  expect(Math.hypot(a.pos.x - b.pos.x, a.pos.z - b.pos.z)).toBeLessThan(0.01);
});

it('waits for everybody: the last kart gets a time too', () => {
  const w = world([0, 1]);
  while (w.race!.phase === 'countdown') w.tick(() => NEUTRAL_INPUT);
  const finish = (slot: number) => Object.assign(w.race!.racers.get(slot)!, { finished: true, finishTime: w.race!.time });
  finish(0);
  w.race!.finishOrder.push(0);
  w.tick(() => NEUTRAL_INPUT);
  expect(w.race!.phase).toBe('racing');
  finish(1);
  w.race!.finishOrder.push(1);
  w.tick(() => NEUTRAL_INPUT);
  expect(w.race!.phase).toBe('done');
});
