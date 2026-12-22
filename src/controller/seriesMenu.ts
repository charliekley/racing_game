/**
 * The race menu on the phone: pick the mode and the track (menu owner, usually P1), or
 * pick the next track in "Loser picks" (the last-place player). A full-screen overlay with
 * a column of mode buttons and a row of track cards, each with a small map picture the TV drew.
 *
 * It only shows state and reports taps through `actions`; main.ts sends them to the host,
 * and the host decides whether they are allowed (never trust the phone, never trust the host
 * blindly either: the cards were already validated by parseTrackCards).
 *
 * Web concept: the track pictures are "data URLs" (`data:image/webp;base64,...`): the image
 * bytes written as text, so they can travel inside one JSON message and be used as an <img src>.
 */
import type { ForcedKind } from '../shared/forcedChoice';
import { CUPS } from '../shared/cups';
import type { SeriesInfo, SeriesMode, TrackCard } from '../shared/protocol';

export interface SeriesMenuActions {
  setMode(mode: SeriesMode): void;
  setTrack(track: number): void;
  setCup(cup: number): void;
  setSip(on: boolean): void;
  setMirror(on: boolean): void;
  pick(track: number): void;
  stop(): void;
  /** Forced pop-up finished: the host stops waiting for us. `track` = the chosen track (omitted in Grand Prix). */
  finish(track?: number): void;
}

const MODES: { mode: SeriesMode; label: string; sub: string }[] = [
  { mode: 'single', label: 'Single race', sub: 'One track of your choice' },
  { mode: 'gp', label: 'Grand Prix', sub: 'A cup of four races, for points' },
  { mode: 'loser', label: 'Loser picks', sub: 'Last place chooses the next track' },
  { mode: 'vote', label: 'Vote', sub: 'Everybody votes for the next track' },
  { mode: 'time', label: 'Time trial', sub: 'Beat the ghost of the best run' },
];

export type MenuKind = ForcedKind;

/**
 * The same overlay has two personalities:
 *  - normal (opened with a button): mode + tracks together, with a DONE button;
 *  - forced (`sync`): the host needs a decision from this phone, so there is NO close button.
 *    Setup is two steps (mode, then the track, or the cup in a Grand Prix), Loser picks is one (track).
 *    It closes only when the host's state says the choice was made (by us, or by the host keyboard),
 *    or somebody else became the chooser, so it can never trap anybody.
 */

export class SeriesMenu {
  readonly root: HTMLElement;
  private readonly title: HTMLElement;
  private readonly modes: HTMLElement;
  private readonly tracks: HTMLElement;
  private readonly note: HTMLElement;
  private readonly stopBtn: HTMLButtonElement;
  private kind: MenuKind = 'setup';
  private info: SeriesInfo | null = null;
  private cards: TrackCard[] | null = null;
  private canStop = false;
  /** Forced pop-up: which one, and for setup, which step we are on. */
  private forced: ForcedKind | null = null;
  private step: 'mode' | 'track' = 'mode';

  constructor(private readonly actions: SeriesMenuActions) {
    const root = document.createElement('div');
    root.className = 'overlay menu hidden';
    root.innerHTML = `
      <div class="menu-box">
        <div class="menu-head"><span class="menu-title"></span><button type="button" class="menu-close">Done</button></div>
        <div class="menu-body">
          <div class="menu-modes"></div>
          <div class="menu-right"><div class="menu-tracks"></div><div class="menu-note"></div></div>
        </div>
        <button type="button" class="menu-stop">Stop and show the podium</button>
      </div>`;
    this.root = root;
    this.title = root.querySelector('.menu-title') as HTMLElement;
    this.modes = root.querySelector('.menu-modes') as HTMLElement;
    this.tracks = root.querySelector('.menu-tracks') as HTMLElement;
    this.note = root.querySelector('.menu-note') as HTMLElement;
    this.stopBtn = root.querySelector('.menu-stop') as HTMLButtonElement;
    (root.querySelector('.menu-close') as HTMLElement).addEventListener('click', () => {
      if (this.forced && this.step === 'track') {
        this.step = 'mode'; // forced setup: back to the mode step
        this.render();
      } else this.close();
    });
    this.stopBtn.addEventListener('click', () => {
      this.close();
      actions.stop();
    });
  }

  get isOpen(): boolean {
    return !this.root.classList.contains('hidden');
  }

  open(kind: MenuKind): void {
    this.kind = kind;
    this.root.classList.remove('hidden');
    this.render();
  }

  close(): void {
    if (this.forced) return; // a forced pop-up only closes through sync()
    this.root.classList.add('hidden');
  }

  /** Called with every state change: show the forced pop-up when this phone must choose, hide it when it no longer must. */
  sync(forced: ForcedKind | null): void {
    if (forced === this.forced) return;
    this.forced = forced;
    this.step = 'mode';
    if (forced) {
      this.kind = forced;
      this.root.classList.remove('hidden');
    } else {
      this.root.classList.add('hidden');
    }
    this.render();
  }

  /** New state from the host (series info, preview cards, whether this phone may STOP). */
  update(info: SeriesInfo, cards: TrackCard[] | null, canStop: boolean): void {
    this.info = info;
    this.cards = cards;
    this.canStop = canStop;
    if (this.isOpen) this.render();
  }

  private render(): void {
    const info = this.info;
    if (!info) return;
    const voting = this.kind === 'vote';
    const picking = voting || this.kind === 'pick'; // choosing the next track of a running series
    const forced = this.forced !== null;
    const modeStep = forced && !picking && this.step === 'mode';
    const trackStep = forced && !picking && this.step === 'track';
    this.root.classList.toggle('forced', forced);
    this.title.textContent = voting ? 'Vote for the next track' : picking ? 'Pick the next track' : modeStep ? 'What are we racing?' : trackStep ? (info.mode === 'gp' ? 'Pick a cup' : 'Pick a track') : 'Race setup';
    this.modes.classList.toggle('hidden', picking || trackStep);
    this.root.querySelector('.menu-right')!.classList.toggle('hidden', modeStep);
    this.stopBtn.classList.toggle('hidden', !(picking && this.canStop));
    // Normal setup has DONE; the forced track step has a way back to the modes; other forced screens have no button at all.
    const close = this.root.querySelector('.menu-close') as HTMLElement;
    close.classList.toggle('hidden', picking || modeStep);
    close.textContent = trackStep ? 'Back' : 'Done';

    // Mode buttons (setup only).
    this.modes.replaceChildren(
      ...MODES.map((m) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = `menu-mode${info.mode === m.mode ? ' on' : ''}`;
        const l = document.createElement('b');
        l.textContent = m.label;
        const s = document.createElement('small');
        s.textContent = m.sub;
        b.append(l, s);
        b.addEventListener('click', () => {
          this.actions.setMode(m.mode);
          if (modeStep) {
            this.step = 'track'; // (Grand Prix: the cups)
            this.info = { ...info, mode: m.mode }; // show the right list at once, without waiting for the host's answer
            this.render();
          }
        });
        return b;
      }),
      this.switches(info),
    );

    // Grand Prix: the cups instead of the tracks.
    const gp = !picking && info.mode === 'gp';
    this.tracks.classList.toggle('cups', gp);
    this.tracks.classList.toggle('vote', voting);
    this.note.textContent = '';
    if (gp) {
      this.tracks.replaceChildren(...CUPS.map((_, i) => this.cupCard(i, info, trackStep)));
      return;
    }
    const count = this.cards?.length ?? 4;
    this.tracks.replaceChildren(
      ...Array.from({ length: count }, (_, i) => i).filter((i) => !voting || info.vote?.options.includes(i)).map((i) => {
        const card = this.cards?.[i];
        const b = document.createElement('button');
        b.type = 'button';
        b.className = `tile${!picking && info.track === i ? ' on' : ''}`;
        if (card) {
          const img = document.createElement('img');
          img.src = card.img;
          img.alt = '';
          const name = document.createElement('b');
          name.textContent = card.name;
          const meta = document.createElement('small');
          meta.textContent = `${card.laps} laps · ${card.km} km`;
          b.append(img, name, meta);
        } else {
          b.textContent = '…';
        }
        b.addEventListener('click', () => {
          if (picking) {
            this.close(); // (does nothing while forced: the host's answer closes it)
            this.actions.pick(i);
          } else if (trackStep) this.actions.finish(i);
          else this.actions.setTrack(i);
        });
        return b;
      }),
    );
  }

  /** House rules: switches that go with any mode. */
  private switches(info: SeriesInfo): HTMLElement {
    const row = document.createElement('div');
    row.className = 'menu-rules';
    row.append(
      this.ruleSwitch('Sip Kart', 'A Cheers item: everyone else sips', info.sip === true, (on) => this.actions.setSip(on)),
      this.ruleSwitch('Mirror', 'Left and right are swapped', info.mirror === true, (on) => this.actions.setMirror(on)),
    );
    return row;
  }

  private ruleSwitch(label: string, sub: string, on: boolean, set: (on: boolean) => void): HTMLElement {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `menu-sip${on ? ' on' : ''}`;
    b.setAttribute('role', 'switch');
    b.setAttribute('aria-checked', String(on));
    b.innerHTML = `<span><b>${label}</b><small>${sub}</small></span><i></i>`; // (fixed texts from above)
    b.addEventListener('click', () => set(!on));
    return b;
  }

  /** One Grand Prix cup: up to four little course pictures, its name and what it plays. */
  private cupCard(i: number, info: SeriesInfo, finish: boolean): HTMLElement {
    const cup = CUPS[i];
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `cup${(info.cup ?? 0) === i ? ' on' : ''}`;
    const names = Array.isArray(cup.tracks) ? (cup.tracks as readonly string[]) : [];
    const strip = document.createElement('span');
    strip.className = 'cup-strip';
    for (const n of names) {
      const img = document.createElement('img');
      img.alt = '';
      const card = this.cards?.find((c) => c.name === n);
      if (card) img.src = card.img;
      strip.appendChild(img);
    }
    if (!names.length) strip.textContent = cup.tracks === 'all' ? `${this.cards?.length ?? 10} races` : '4 races';
    const name = document.createElement('b');
    name.textContent = cup.name;
    const sub = document.createElement('small');
    sub.textContent = names.length ? names.join(', ') : cup.tracks === 'all' ? 'Every track, about 35 minutes' : 'Four surprise tracks';
    b.append(strip, name, sub);
    b.addEventListener('click', () => {
      this.actions.setCup(i);
      if (finish) this.actions.finish();
    });
    return b;
  }
}
