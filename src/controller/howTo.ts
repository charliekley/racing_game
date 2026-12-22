/**
 * "How to play": the four things nobody finds out alone, one picture and one line each.
 * Opens by itself the first time a phone gets to READY, later with the button there.
 */
const SEEN_KEY = 'tiltkart.howToSeen';

/** Line drawings, 48 x 48, coloured by CSS (stroke = text colour, class "hot" = accent). */
const TIPS: readonly { title: string; text: string; art: string }[] = [
  {
    title: 'Start',
    text: 'Press Gas just before GO',
    art: '<circle cx="24" cy="10" r="5" /><circle cx="24" cy="24" r="5" /><circle class="hot fill" cx="24" cy="38" r="5" />',
  },
  {
    title: 'Drift',
    text: 'Hold Drift in a bend, let go for a boost',
    art: '<path d="M10 42C10 22 20 10 40 10" /><path d="M33 4l7 6-7 6" /><path class="hot" d="M20 44c0-12 6-20 18-23M29 45c0-7 3-12 10-14" />',
  },
  {
    title: 'Trick',
    text: 'Flick the phone in the air off a jump',
    art: '<path d="M4 42h14l10-12v12z" /><rect class="hot" x="28" y="10" width="16" height="9" rx="2" transform="rotate(-20 36 14)" /><path class="hot" d="M26 8c2-3 5-5 9-5M46 20c-1 3-4 5-7 6" />',
  },
  {
    title: 'Throw back',
    text: 'Swipe down on Item',
    art: '<rect x="8" y="4" width="32" height="20" rx="4" /><path class="hot" d="M24 14v28M15 34l9 9 9-9" />',
  },
];

export class HowTo {
  readonly root: HTMLElement;

  constructor() {
    this.root = document.createElement('div');
    this.root.className = 'overlay how hidden';
    // Fixed text from this file only, so innerHTML is safe here.
    this.root.innerHTML = `
      <h2>How to play</h2>
      <div class="how-tips">${TIPS.map((t) => `<div class="how-tip"><svg viewBox="0 0 48 48" aria-hidden="true">${t.art}</svg><b>${t.title}</b><p>${t.text}</p></div>`).join('')}</div>
      <button type="button" class="big-btn">Got it</button>`;
    this.root.querySelector('button')!.addEventListener('click', () => this.close());
  }

  open(): void {
    this.root.classList.remove('hidden');
    try {
      localStorage.setItem(SEEN_KEY, '1');
    } catch {
      /* storage blocked: it will open by itself again next time */
    }
  }

  /** Open it unless this phone has seen it before. */
  openOnce(): void {
    try {
      if (localStorage.getItem(SEEN_KEY)) return;
    } catch {
      return; // cannot remember: never nag
    }
    this.open();
  }

  close(): void {
    this.root.classList.add('hidden');
  }
}
