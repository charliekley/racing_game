/**
 * The shared time trial list, in a small free online database (Google's "Firebase Realtime Database").
 *
 * Web concept: this website is only files, so it has nowhere to keep something for everybody. A hosted database does. It
 * is one big JSON tree, and every branch has a web address: GET <address>/times/<track>.json reads it, PUT writes it.
 * There is no password in the page (anybody could read it there anyway). What protects the data are RULES that run on
 * the server (docs/leaderboard-rules.json): a write must look like a real time, and may only replace a SLOWER one.
 * Somebody determined can still send a made-up time; for a game among friends that is fine.
 *
 * Setup: see docs/LEADERBOARD.md. Without an address the game keeps times on this laptop only.
 */
import { parseGhost, type Ghost } from '../shared/ghost';
import { BOARD_SIZE, parseRow, type OnlineRow, type TrialRow } from './timeTrials';

/** The address of the database, like 'https://tilt-kart-default-rtdb.firebaseio.com'. Empty = no shared list. */
export const TIMES_DB = 'https://tilt-kart-time-trials-default-rtdb.firebaseio.com';

const TIMEOUT_MS = 6000;

/** Stored with short field names (the ghost is big enough already). */
const pack = (r: TrialRow) => ({ n: r.name, t: Math.round(r.time * 1000) / 1000, c: r.loadout.character, k: r.loadout.kart });
const unpack = (x: unknown): Record<string, unknown> => {
  const o = (x ?? {}) as Record<string, unknown>;
  return { name: o.n, time: o.t, loadout: { character: o.c, kart: o.k }, laps: o.l, data: o.d };
};

/** A database key may not contain . $ # [ ] / so everything unusual in a name becomes _<code>. */
export const nameKey = (name: string): string => [...name.toLowerCase()].map((c) => (/[a-z0-9-]/.test(c) ? c : `_${c.codePointAt(0)!.toString(16)}_`)).join('');

export class OnlineTimes {
  constructor(private readonly base: string) {}

  private async call(path: string, query: Record<string, string> = {}, body?: unknown): Promise<unknown> {
    const url = new URL(this.base);
    url.pathname = `${url.pathname.replace(/\/$/, '')}/${path}.json`;
    for (const [k, v] of Object.entries(query)) url.searchParams.set(k, v);
    const res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS), ...(body === undefined ? {} : { method: 'PUT', body: JSON.stringify(body) }) });
    if (!res.ok) throw Object.assign(new Error(`times database: ${res.status}`), { status: res.status });
    return res.json();
  }

  /** A write the rules refuse (someone was faster meanwhile) is no failure: false. */
  private async put(path: string, body: unknown): Promise<boolean> {
    try {
      await this.call(path, {}, body);
      return true;
    } catch (err) {
      const status = (err as { status?: number }).status;
      if (status === 401 || status === 403) return false;
      throw err;
    }
  }

  /** The fastest times of a track. */
  async rows(key: string): Promise<OnlineRow[]> {
    const x = await this.call(`times/${key}`, { orderBy: '"t"', limitToFirst: String(BOARD_SIZE) });
    return Object.entries((x ?? {}) as Record<string, unknown>).flatMap(([who, r]) => {
      const row = parseRow(unpack(r));
      return row ? [{ ...row, who }] : [];
    });
  }

  /** The recorded run, and whose line in the list it belongs to (`who`). */
  async ghost(key: string): Promise<{ ghost: Ghost; who: string } | null> {
    const x = await this.call(`ghosts/${key}`);
    const ghost = parseGhost(unpack(x));
    const who = (x as { w?: unknown } | null)?.w;
    return ghost && typeof who === 'string' ? { ghost, who } : null;
  }

  /** `at` is filled in by the server's own clock. */
  sendRow(key: string, r: TrialRow): Promise<boolean> {
    return this.put(`times/${key}/${nameKey(r.name)}`, { ...pack(r), at: { '.sv': 'timestamp' } });
  }

  sendGhost(key: string, g: Ghost): Promise<boolean> {
    return this.put(`ghosts/${key}`, { ...pack(g), w: nameKey(g.name), l: g.laps.map((t) => Math.round(t * 1000) / 1000), d: g.data });
  }
}
