/** The list of fastest time trial times on the results screen. Names come from phones and the internet: textContent only. */
import { CHARACTERS } from '../shared/characters';
import { formatTime } from './raceTime';
import { BOARD_SIZE, sameName, type TrialRow } from './timeTrials';

export interface TimesBoard {
  root: HTMLElement;
  show(board: { rows: readonly TrialRow[]; shared: boolean }): void;
}

/** `racers` = who just drove (their lines are marked). */
export function buildTimesBoard(racers: readonly string[]): TimesBoard {
  const root = document.createElement('div');
  root.className = 'times-board';
  const head = document.createElement('h3');
  const list = document.createElement('ol');
  root.append(head, list);
  return {
    root,
    show({ rows, shared }) {
      head.textContent = shared ? 'Fastest times' : 'Fastest times on this laptop';
      list.replaceChildren(
        ...rows.slice(0, BOARD_SIZE).map((r, i) => {
          const li = document.createElement('li');
          li.classList.toggle('mine', racers.some((n) => sameName(n, r.name)));
          for (const text of [String(i + 1), r.name, CHARACTERS[r.loadout.character].name, formatTime(r.time)]) {
            const s = document.createElement('span');
            s.textContent = text;
            li.appendChild(s);
          }
          return li;
        }),
      );
    },
  };
}
