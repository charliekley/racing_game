/**
 * Awards at the end of a series: counts what every person did in its races and hands out a few titles next to the
 * final standings ("Best aim: Charlie, 9 hits"). Bots win none. Pure logic, no DOM.
 */
import type { WorldEvent } from '../sim/world';

type Stat = 'hits' | 'gotHit' | 'falls' | 'drifts' | 'tricks' | 'items' | 'sips';

/** In order of interest. `min`: fewer than this is nothing to celebrate. */
const AWARDS: readonly { stat: Stat; title: string; unit: [one: string, many: string]; min: number }[] = [
  { stat: 'hits', title: 'Best aim', unit: ['hit', 'hits'], min: 2 },
  { stat: 'sips', title: 'Thirstiest', unit: ['sip', 'sips'], min: 2 },
  { stat: 'falls', title: 'Frequent flyer', unit: ['fall', 'falls'], min: 2 },
  { stat: 'gotHit', title: 'Magnet for trouble', unit: ['hit taken', 'hits taken'], min: 3 },
  { stat: 'drifts', title: 'Drift master', unit: ['drift boost', 'drift boosts'], min: 5 },
  { stat: 'tricks', title: 'Show-off', unit: ['trick', 'tricks'], min: 5 },
  { stat: 'items', title: 'Big spender', unit: ['item used', 'items used'], min: 3 },
];

export interface Award {
  title: string;
  slot: number;
  /** "9 hits" */
  detail: string;
}

export class SeriesStats {
  private readonly counts = new Map<number, Partial<Record<Stat, number>>>();

  private add(slot: number, stat: Stat): void {
    let c = this.counts.get(slot);
    if (!c) this.counts.set(slot, (c = {}));
    c[stat] = (c[stat] ?? 0) + 1;
  }

  /** Called with the events of every simulation step. */
  record(events: readonly WorldEvent[]): void {
    for (const e of events) {
      if (e.kind === 'hit') {
        this.add(e.slot, 'gotHit');
        if (e.attacker !== null && e.attacker !== e.slot) this.add(e.attacker, 'hits');
      } else if (e.kind === 'respawn') this.add(e.slot, 'falls');
      else if (e.kind === 'miniTurbo') this.add(e.slot, 'drifts');
      else if (e.kind === 'trickBoost') this.add(e.slot, 'tricks');
      else if (e.kind === 'itemUse') this.add(e.slot, 'items');
      else if (e.kind === 'sip') this.add(e.slot, 'sips');
    }
  }

  /** A player left: somebody else may take their slot. */
  drop(slot: number): void {
    this.counts.delete(slot);
  }

  /**
   * One award per person, up to `slots.length`. Each award goes to whoever has the most of it; somebody who already
   * has one is passed over, so that everybody gets a title when there is any reason for one.
   */
  awards(slots: readonly number[]): Award[] {
    const out: Award[] = [];
    const left = new Set(slots);
    for (const a of AWARDS) {
      const of = (s: number) => this.counts.get(s)?.[a.stat] ?? 0;
      const most = Math.max(0, ...slots.map(of));
      const slot = slots.find((s) => of(s) === most);
      if (slot === undefined || most < a.min || !left.delete(slot)) continue;
      out.push({ title: a.title, slot, detail: `${most} ${a.unit[most === 1 ? 0 : 1]}` });
    }
    return out;
  }
}
