import { describe, expect, it } from 'vitest';
import type { WorldEvent } from '../sim/world';
import { isWatchMessage, packEvents, parseEvents, parsePlayers, parseRace, parseResults } from './messages';

const racer = { slot: 0, name: 'Ann', color: 2, bot: false, loadout: { character: 1, kart: 2 }, wins: 3 };
const race = { t: 'race', id: 7, track: 'X', laps: 3, knockout: false, racers: [racer, { ...racer, slot: 4, name: 'Pip', bot: true }] };

describe('screen messages', () => {
  it('recognises a watch request only', () => {
    expect(isWatchMessage({ t: 'watch', v: 1 })).toBe(true);
    for (const x of [null, 'watch', { t: 'hello', v: 1 }, { t: 'watch' }]) expect(isWatchMessage(x)).toBe(false);
  });

  it('accepts a race and refuses broken ones', () => {
    expect(parseRace(race)).toEqual({ id: 7, track: 'X', laps: 3, knockout: false, mirror: false, timeTrial: false, racers: race.racers });
    const bad = [
      null, { ...race, id: -1 }, { ...race, laps: 0 }, { ...race, track: 5 }, { ...race, racers: [] }, { ...race, racers: [racer, racer] },
      { ...race, racers: [{ ...racer, slot: 99 }] }, { ...race, racers: [{ ...racer, loadout: { character: 99, kart: 0 } }] }, { ...race, racers: new Array(17).fill(racer) },
    ];
    for (const b of bad) expect(parseRace(b)).toBeNull();
    expect(parseRace({ ...race, racers: [{ ...racer, name: 'x'.repeat(500) }] })!.racers[0].name.length).toBeLessThanOrEqual(12);
  });

  it('checks players and results', () => {
    expect(parsePlayers({ phase: 'lobby', list: [{ slot: 1, name: 'Bo', color: 1 }] })).toEqual({ phase: 'lobby', list: [{ slot: 1, name: 'Bo', color: 1 }] });
    expect(parsePlayers({ phase: 'party', list: [] })).toBeNull();
    expect(parsePlayers({ phase: 'lobby', list: [{ slot: 7, name: 'Bo', color: 1 }] })).toBeNull();
    const r = parseResults({ heading: 'H', rows: [{ place: 1, name: 'Ann', color: 'red;}', time: '1:00', best: '0:20', gain: 15 }], standings: [] })!;
    expect(r.rows[0]).toEqual({ place: 1, name: 'Ann', color: '#888888', time: '1:00', best: '0:20', gain: 15 }); // (no free CSS from the network)
    expect(parseResults({ heading: 'H', rows: [{}], standings: [] })).toBeNull();
  });

  it('sends events without the noisy ones, and checks them on arrival', () => {
    const events: WorldEvent[] = [
      { kind: 'go' }, { kind: 'slipCharge', slot: 1, progress: 0.5 }, { kind: 'wall', slot: 1, impact: 7.123456 },
      { kind: 'hit', slot: 1, by: 'seeker', attacker: null }, { kind: 'itemGet', slot: 2, item: { id: 'dash', count: 3 } },
    ];
    const list = packEvents(events);
    expect(list).toEqual([events[0], { kind: 'wall', slot: 1, impact: 7.12 }, events[3], events[4]]);
    expect(parseEvents({ id: 1, tick: 5, list: JSON.parse(JSON.stringify(list)) })!.list).toEqual(list);
    const rubbish = [null, 5, { kind: 'nope' }, { kind: 'constructor' }, { kind: 'wall', slot: 99, impact: 1 }, { kind: 'wall', slot: 1, impact: null }, { kind: 'itemUse', slot: 1, id: 'bomb' }, { kind: 'slipCharge', slot: 1, progress: 1 }];
    expect(parseEvents({ id: 1, tick: 5, list: rubbish })!.list).toEqual([]);
    expect(parseEvents({ id: 1, tick: -5, list: [] })).toBeNull();
  });
});
