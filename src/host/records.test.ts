import { describe, expect, it } from 'vitest';
import { RecordBook } from './records';

const track = { name: 'Ember Peaks', laps: 3, length: 1800.4 };
function fakeStore(initial?: string) {
  let text = initial ?? null;
  return { getItem: () => text, setItem: (_k: string, v: string) => void (text = v) };
}

describe('track records', () => {
  it('the first times are records, and they survive a reload', () => {
    const store = fakeStore();
    const runs = [{ name: 'Ada', bestLap: 50, raceTime: 160 }, { name: 'Marko', bestLap: 49, raceTime: 162 }];
    expect(new RecordBook(store).submit(track, runs)).toEqual({ lap: 1, race: 0 });
    expect(new RecordBook(store).get(track)).toEqual({ lap: { time: 49, name: 'Marko' }, race: { time: 160, name: 'Ada' } });
  });

  it('only a faster time replaces a record', () => {
    const book = new RecordBook(null);
    book.submit(track, [{ name: 'Ada', bestLap: 50, raceTime: 160 }]);
    expect(book.submit(track, [{ name: 'Marko', bestLap: 50, raceTime: 170 }])).toEqual({ lap: null, race: null });
    expect(book.submit(track, [{ name: 'Marko', bestLap: 48, raceTime: null }])).toEqual({ lap: 0, race: null });
    expect(book.get(track)).toEqual({ lap: { time: 48, name: 'Marko' }, race: { time: 160, name: 'Ada' } });
  });

  it('a rebuilt track starts without records', () => {
    const book = new RecordBook(null);
    book.submit(track, [{ name: 'Ada', bestLap: 50, raceTime: 160 }]);
    expect(book.get({ ...track, length: 1650 })).toEqual({});
  });

  it('ignores damaged storage', () => {
    expect(new RecordBook(fakeStore('{oops')).get(track)).toEqual({});
    expect(new RecordBook(fakeStore('null')).get(track)).toEqual({});
    expect(new RecordBook(fakeStore('{"Ember Peaks|3|1800":{"lap":{"time":"x","name":1}}}')).get(track).lap).toBeUndefined();
  });
});
