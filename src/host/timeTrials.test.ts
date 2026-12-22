import { afterEach, describe, expect, it, vi } from 'vitest';
import { GhostRecorder, GhostTrack, type GhostFrame } from '../shared/ghost';
import { TimeTrials, trialKey, type TrialTrack } from './timeTrials';
import { OnlineTimes, nameKey } from './timesOnline';

const T: TrialTrack = { name: 'Dino Park', laps: 3, length: 1500.4, mirror: false };
const loadout = { character: 2, kart: 1 };
const frame = (x: number, heading = 0): GhostFrame => ({ x, y: 3.5, z: -x, heading, steer: 0.5, driftDir: -1, driftTier: 2, boosting: true, grounded: false });
function recording(seconds: number): string {
  const r = new GhostRecorder();
  for (let i = 0; i <= seconds * 60; i++) r.add(i / 60, frame((i / 60) * 30, (i / 60) * 2));
  return r.pack()!;
}
function store() {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
}
const run = (name: string, time: number, data: string | null = recording(3)) => ({ name, time, loadout, laps: [time / 3, (2 * time) / 3, time], data });

/** The database, in memory, with the "only faster" rule. */
function fakeDatabase() {
  const db = new Map<string, Record<string, unknown>>();
  let up = true;
  vi.stubGlobal('fetch', async (url: URL, init?: { method?: string; body?: string }) => {
    if (!up) throw new Error('offline');
    const path = url.pathname.slice(1).replace('.json', '');
    if (init?.method === 'PUT') {
      const body = JSON.parse(init.body!) as { t: number };
      const old = db.get(path) as { t: number } | undefined;
      if (old && body.t >= old.t) return new Response('{"error":"Permission denied"}', { status: 401 });
      db.set(path, body);
      return new Response(init.body);
    }
    const kids = [...db].filter(([k]) => k.startsWith(`${path}/`)).map(([k, v]) => [k.slice(path.length + 1), v]);
    return new Response(JSON.stringify(db.get(path) ?? (kids.length ? Object.fromEntries(kids) : null)));
  });
  return { db, setUp: (on: boolean) => (up = on) };
}
afterEach(() => vi.unstubAllGlobals());

describe('ghost recording', () => {
  it('plays back what was recorded, also across a full turn', () => {
    const g = GhostTrack.unpack(recording(10))!;
    for (const t of [0, 1.234, 5, 9.5]) {
      const f = g.at(t);
      expect(f.x).toBeCloseTo(t * 30, 0);
      expect(f.y).toBe(3.5);
      expect(Math.cos(f.heading - t * 2)).toBeGreaterThan(0.999);
      expect(f).toMatchObject({ driftDir: -1, driftTier: 2, boosting: true, grounded: false });
    }
    expect(g.at(5).speed).toBeCloseTo(30 * Math.SQRT2, 0);
    expect(g.at(99).x).toBeCloseTo(300, 0); // stays at the end
  });
  it('refuses damaged data', () => {
    for (const bad of ['', 'x', '%%%', btoa('123456789012345')]) expect(GhostTrack.unpack(bad)).toBeNull();
  });
});

describe('time trial times', () => {
  it('keeps one best time per name and the ghost of the fastest run', () => {
    const s = store();
    const a = new TimeTrials(s, null);
    expect(a.submit(T, [run('Ana', 150), run('Bo', 160)])).toEqual([{ best: true, first: true }, { best: true, first: false }]);
    expect(a.submit(T, [run('ana', 155)])).toEqual([{ best: false, first: false }]);
    expect(a.submit(T, [run('Bo', 149)])).toEqual([{ best: true, first: true }]);
    const b = new TimeTrials(s, null); // after a reload
    expect(b.board(T)).toMatchObject({ shared: false, rows: [{ name: 'Bo', time: 149 }, { name: 'Ana', time: 150 }] });
    expect(b.ghost(T)).toMatchObject({ name: 'Bo', time: 149 });
    expect(b.board({ ...T, mirror: true }).rows).toEqual([]);
    expect(b.board({ ...T, length: 1600 }).rows).toEqual([]);
  });

  it('shares times and the ghost between two laptops', async () => {
    fakeDatabase();
    const net = new OnlineTimes('https://db.example');
    const mine = new TimeTrials(store(), net);
    mine.submit(T, [run('Ana', 150.12345)]);
    await mine.refresh(T);
    const theirs = new TimeTrials(store(), net);
    await theirs.refresh(T);
    expect(theirs.board(T)).toMatchObject({ shared: true, rows: [{ name: 'Ana', time: 150.123, loadout }] });
    expect(theirs.ghost(T)).toMatchObject({ name: 'Ana', time: 150.123 });
    theirs.submit(T, [run('Bo', 140)]);
    await theirs.refresh(T);
    await mine.refresh(T);
    expect(mine.board(T).rows.map((r) => r.name)).toEqual(['Bo', 'Ana']);
    expect(mine.ghost(T)?.name).toBe('Bo');
  });

  it('sends times driven offline later, and never replaces a faster one', async () => {
    const { db, setUp } = fakeDatabase();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const net = new OnlineTimes('https://db.example');
    const key = trialKey(T);
    setUp(false);
    const a = new TimeTrials(store(), net);
    a.submit(T, [run('Ana', 150)]);
    await a.refresh(T); // must not throw
    expect(a.board(T)).toMatchObject({ shared: false, rows: [{ name: 'Ana' }] });
    setUp(true);
    await a.refresh(T);
    expect(db.get(`times/${key}/ana`)).toMatchObject({ t: 150 });
    expect(await net.sendRow(key, { name: 'Ana', time: 151, loadout })).toBe(false);
    expect(db.get(`times/${key}/ana`)).toMatchObject({ t: 150 });
    warn.mockRestore();
  });

  it('makes safe database keys from any name', () => {
    expect(nameKey('A.b/#$[]é😀')).toMatch(/^[a-z0-9_-]+$/);
    expect(nameKey('a_b')).not.toBe(nameKey('a.b'));
  });
});
