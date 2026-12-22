/**
 * REMOTE SCREEN (/screen/): a friend far away opens this page on their own laptop and sees their player's view of
 * the race, drawn by their own graphics card. Their phone is the controller, exactly as if they were in the room.
 *
 * No video is sent. The host sends about 30 small snapshots of the race per second (where every kart is, which
 * item boxes are there...) and this page runs the same renderer as the TV on them, so the picture is sharp and only
 * as late as the network trip plus one or two snapshots.
 *
 * Flow: room code -> connect -> pick the player(s) driving here -> wait / race / results, following the host from
 * race to race. If the link drops, the page keeps trying and picks the race up again.
 */
import '../host/hud.css';
import './screen.css';
import { AudioEngine } from '../audio';
import { Game, type GamePlayers } from '../host/game';
import { FrameClock } from '../host/frameClock';
import { PlayerSlots } from '../host/playerSlots';
import { gpuName, presetByName, presetNameForGpu } from '../render/gpuTier';
import { DEFAULT_QUALITY, QUALITY_PRESETS } from '../render/scene';
import { colorHex } from '../shared/colors';
import { PeerControllerTransport } from '../shared/net/peerTransport';
import { decodeSnapshot } from '../shared/net/snapshot';
import { RoomNotFoundError, type Link } from '../shared/net/transport';
import { NEUTRAL_INPUT } from '../shared/protocol';
import { normalizeRoomCode } from '../shared/roomCode';
import { Signal } from '../shared/signal';
import { enableWakeLock } from '../shared/wakeLock';
import { DEV_TRACKS, TRACKS } from '../track';
import { parseEvents, parsePlayers, parseRace, parseResults, SCREEN_VERSION, type RaceSetup, type ScreenPlayer, type ScreenResults, type WatchMessage } from './messages';
import { RemoteRace } from './remoteRace';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

/** Silent for this long = the link is dead (the host pings every second). */
const SILENCE_MS = 4000;
const RETRY_MS = 1500;
/** A person watches one view, a couple shares the laptop with two. */
const MAX_VIEWS = 2;

const params = new URLSearchParams(location.search);

// --- State ---------------------------------------------------------------------------------------------------

let room = normalizeRoomCode(params.get('room'));
let link: Link | null = null;
/** A problem that trying again does not solve (shown instead of everything else). */
let fatal = '';
let lastHeard = 0;
let people: ScreenPlayer[] = [];
let inLobby = true;
/** Slots of the players driving here (?p=1 or ?p=1,3 in the address: survives a reload). */
let chosen = (params.get('p') ?? '').split(',').map((s) => Number(s) - 1).filter((s) => Number.isInteger(s) && s >= 0 && s < 4).slice(0, MAX_VIEWS);
let picking = chosen.length === 0;
let race: RemoteRace | null = null;
let results: ScreenResults | null = null;
let paused = false;
/** The slots Game currently has views for ('' = this race is not being drawn). */
let shown = '';
/** The first picture of this race has been drawn. */
let drawn = false;

function rememberInAddress() {
  const q = new URLSearchParams(location.search);
  if (room) q.set('room', room);
  else q.delete('room');
  if (chosen.length) q.set('p', chosen.map((s) => s + 1).join(','));
  const text = q.toString().replace(/%2C/g, ',');
  history.replaceState(null, '', text ? `?${text}` : location.pathname);
}

// --- Drawing the race: the TV's Game, fed by `race` -----------------------------------------------------------

/** Who is in the race, in the shape Game expects. Nobody here sends input or has a phone, so most of it does nothing. */
const slots = new PlayerSlots();
const players: GamePlayers = {
  slots,
  isBot: (slot) => slots.slots[slot]?.owner.kind === 'bot',
  winsOfSlot: (slot) => race?.setup.racers.find((r) => r.slot === slot)?.wins ?? 0,
  recordWin: () => undefined,
  inputFor: () => NEUTRAL_INPUT,
  sendTo: () => undefined,
  broadcast: () => undefined,
  setTrackMessage: () => undefined,
  levelPending: () => [],
  endLevelCheck: () => undefined,
  onRemoved: new Signal<number>(),
};

const audio = new AudioEngine();
const urlQuality = presetByName(params.get('quality')); // ?quality=low|medium|high, for testing
let quality = urlQuality ?? presetByName(presetNameForGpu(gpuName())) ?? DEFAULT_QUALITY;
let game: Game | null = null;

/** Set Game up for the current race and the chosen views (also when somebody changes the player mid-race). */
function showRace() {
  if (!race || picking) return;
  const views = chosen.filter((s) => race!.slots.includes(s) && s < slots.slots.length);
  if (views.length === 0) {
    picking = true; // the chosen player is not in this race
    return;
  }
  const key = `${race.setup.id}:${views.join()}`;
  if (key === shown) return;
  const name = race.setup.track;
  const def = [...TRACKS, ...(import.meta.env.DEV ? DEV_TRACKS : [])].find((t) => t.name === name);
  if (!def) {
    fatal = 'This page is out of date. Reload it.';
    return;
  }
  $('game').classList.remove('hidden'); // (the renderer measures its element)
  game ??= new Game($('game'), players, {
    onGo: () => undefined,
    onResults: () => undefined,
    onQualityStepDown: () => {
      const next = QUALITY_PRESETS[QUALITY_PRESETS.indexOf(quality) + 1];
      if (next) game!.setQuality((quality = next));
    },
  }, quality);
  if (urlQuality) game.adaptive.enabled = false;
  game.audio = audio;
  game.feed = race;
  game.knockout = race.setup.knockout;
  game.mirror = race.setup.mirror;
  game.timeTrial = race.setup.timeTrial;
  game.setTrack(def);
  game.start(views);
  shown = key;
  drawn = false;
  if (import.meta.env.DEV) (window as unknown as { __game?: Game }).__game = game; // debugging aid (dev server only)
}

function hideRace() {
  if (!shown) return;
  shown = '';
  audio.stopKarts();
}

// --- What the host tells us ------------------------------------------------------------------------------------

function startRace(setup: RaceSetup) {
  results = null;
  if (race?.setup.id === setup.id) return race.reconnected(); // the same race again: the link was gone for a moment
  hideRace();
  slots.slots.fill(null);
  for (const r of setup.racers) {
    if (r.slot >= slots.slots.length) continue; // fill-in bots have no player entry (their names come from the roster)
    slots.slots[r.slot] = {
      index: r.slot, name: r.name, color: r.color, loadout: r.loadout, connected: true, ready: true, stage: 'ready',
      owner: r.bot ? { kind: 'bot', id: r.slot } : { kind: 'phone', clientId: `p${r.slot}` },
    };
  }
  race = new RemoteRace(setup, slots);
  race.paused = paused;
}

function handleMessage(from: Link, m: unknown) {
  lastHeard = performance.now();
  if (typeof m !== 'object' || m === null) return;
  switch ((m as { t?: unknown }).t) {
    case 'ping':
      from.sendEvent({ t: 'pong' });
      return;
    case 'welcome':
      if ((m as { v?: unknown }).v !== SCREEN_VERSION) fatal = 'This page and the host are different versions. Reload both.';
      setPaused(false); // (the host says so next if it is not)
      break;
    case 'reject':
      fatal = (m as { reason?: unknown }).reason === 'full' ? 'Too many screens are watching this room.' : 'This page and the host are different versions. Reload both.';
      from.close();
      break;
    case 'players': {
      const p = parsePlayers(m);
      if (!p) return;
      people = p.list;
      inLobby = p.phase === 'lobby';
      if (inLobby) {
        hideRace();
        race = null;
        results = null;
        audio.playMusic(null);
      }
      break;
    }
    case 'race': {
      const setup = parseRace(m);
      if (!setup) return;
      startRace(setup);
      break;
    }
    case 'ev': {
      const e = parseEvents(m);
      if (e && race && e.id === race.setup.id) race.events(e.tick, e.list);
      return;
    }
    case 'results':
      results = parseResults(m);
      if (results && shown) {
        audio.stopKarts();
        audio.results();
      }
      break;
    case 'paused':
      setPaused((m as { on?: unknown }).on === true);
      break;
    default:
      return;
  }
  render();
}

function setPaused(on: boolean) {
  paused = on;
  if (race) race.paused = on;
  audio.setPaused(on);
}

// --- Connection -------------------------------------------------------------------------------------------------

const transport = new PeerControllerTransport();
let connecting = false;

async function connect() {
  if (connecting || link || !room || fatal) return;
  connecting = true;
  const code = room;
  try {
    const l = await transport.connect(code);
    link = l;
    lastHeard = performance.now();
    l.onEvent.add((m) => handleMessage(l, m));
    l.onInput.add((data) => {
      const s = decodeSnapshot(data);
      if (!s) return;
      lastHeard = performance.now();
      race?.snapshot(s);
    });
    l.onClose.add(() => {
      if (link !== l) return;
      link = null;
      render();
      setTimeout(connect, 300);
    });
    l.sendEvent({ t: 'watch', v: SCREEN_VERSION } satisfies WatchMessage);
  } catch (err) {
    if (err instanceof RoomNotFoundError && people.length === 0 && !race) {
      // Never been in this room: most likely a typing mistake, so ask again.
      room = null;
      rememberInAddress();
      $('code-error').textContent = `No room with the code ${code}.`;
    } else setTimeout(connect, RETRY_MS);
  } finally {
    connecting = false;
    render();
  }
}

setInterval(() => {
  if (link && performance.now() - lastHeard > SILENCE_MS) link.close(); // -> onClose -> connect again
}, 500);

// --- Panels -------------------------------------------------------------------------------------------------------

/** One place decides what is on screen, from the state above. */
function render() {
  if (!fatal && race && !picking && !results) showRace(); // (may find out that the page must ask again)
  const racing = !!shown && !results;
  const panel = fatal ? 'wait' : !room ? 'code' : !link && !race ? 'wait' : picking ? 'pick' : results ? 'results' : racing && drawn ? '' : 'wait';
  for (const id of ['code', 'pick', 'wait', 'results']) $(`panel-${id}`).classList.toggle('hidden', id !== panel);
  $('game').classList.toggle('hidden', !shown);

  if (panel === 'pick') renderPick();
  if (panel === 'results' && results) renderResults(results);
  if (panel === 'wait') {
    const names = chosen.map((s) => people.find((p) => p.slot === s)?.name).filter(Boolean).join(' and ');
    $('wait-title').textContent = fatal || (!link ? 'Connecting…' : race ? 'Loading the track…' : 'Waiting for the race to start');
    $('wait-note').textContent = fatal || race || !link ? '' : names ? `Watching ${names}` : '';
    $('wait-change').classList.toggle('hidden', !!fatal || !link);
  }
  $('paused').classList.toggle('hidden', !(paused && racing && drawn));
  renderNote();
}

function renderNote() {
  const text = fatal ? '' : !link && race ? 'Connection lost. Trying again…' : link && race?.hold && !race.intro && drawn && !results && !picking ? 'Waiting for everybody to hold their phone level' : '';
  const el = $('note');
  if (el.textContent !== text) el.textContent = text;
  el.classList.toggle('hidden', !text);
}

function dot(color: string): HTMLElement {
  const d = document.createElement('span');
  d.className = 'dot';
  d.style.background = color;
  return d;
}

function renderPick() {
  // During a race only its racers can be watched; in the lobby everybody who joined.
  const list = race ? race.setup.racers.filter((r) => !r.bot && r.slot < 4) : people;
  const focused = [...$('pick-list').children].indexOf(document.activeElement!);
  $('pick-list').replaceChildren(
    ...list.map((p) => {
      const b = document.createElement('button');
      b.type = 'button';
      const name = document.createElement('span');
      name.textContent = p.name; // (names come from phones: always textContent, never innerHTML)
      b.append(dot(colorHex(p.color)), name);
      b.setAttribute('aria-pressed', String(chosen.includes(p.slot)));
      b.addEventListener('click', () => {
        chosen = chosen.includes(p.slot) ? chosen.filter((s) => s !== p.slot) : [...chosen, p.slot].slice(-MAX_VIEWS);
        render();
      });
      return b;
    }),
  );
  ($('pick-list').children[focused] as HTMLElement | undefined)?.focus(); // (the buttons are new: keep the keyboard's place)
  $('pick-hint').textContent = list.length === 0 ? 'Nobody has joined yet. Join with your phone first, then pick your name here.' : 'Pick one, or two to split the screen.';
  $<HTMLButtonElement>('pick-done').disabled = !list.some((p) => chosen.includes(p.slot));
}

function renderResults(r: ScreenResults) {
  $('results-title').textContent = r.heading || 'Results';
  const mine = new Set(chosen.map((s) => race?.setup.racers.find((p) => p.slot === s)?.name));
  const row = (name: string, cells: [string, string][], first: string, color: string) => {
    const tr = document.createElement('tr');
    tr.classList.toggle('mine', mine.has(name));
    const place = document.createElement('td');
    place.textContent = first;
    const who = document.createElement('td');
    who.append(dot(color), name);
    tr.append(place, who);
    for (const [text, cls] of cells) {
      const td = document.createElement('td');
      td.className = cls;
      td.textContent = text;
      tr.append(td);
    }
    return tr;
  };
  $('results-rows').replaceChildren(...r.rows.map((x) => row(x.name, [[x.time, 'num'], ...(x.gain === null ? [] : [[`+${x.gain}`, 'num quiet'] as [string, string]])], String(x.place), x.color)));
  $('results-standings').replaceChildren(...r.standings.map((x, i) => row(x.name, [[`${x.points} pts`, 'num']], String(i + 1), x.color)));
}

$<HTMLFormElement>('panel-code').addEventListener('submit', (e) => {
  e.preventDefault(); // (a form would reload the page)
  const code = normalizeRoomCode($<HTMLInputElement>('code').value);
  $('code-error').textContent = code ? '' : 'A room code has four letters.';
  if (!code) return;
  room = code;
  rememberInAddress();
  render();
  void connect();
});
$('pick-done').addEventListener('click', () => {
  picking = false;
  rememberInAddress();
  render();
});
function changePlayer() {
  picking = true;
  render();
}
$('wait-change').addEventListener('click', changePlayer);

// --- The little bar over the race --------------------------------------------------------------------------------

const bar = $('bar');
let barTimer: ReturnType<typeof setTimeout> | undefined;
window.addEventListener('pointermove', () => {
  bar.classList.toggle('on', !!shown && !picking && !results);
  clearTimeout(barTimer);
  barTimer = setTimeout(() => bar.classList.remove('on'), 2500);
});
const soundLabel = () => ($('bar-sound').textContent = audio.muted ? 'Sound on' : 'Sound off');
soundLabel();
window.addEventListener('tiltkart:mute', soundLabel); // (the M key works too)
$('bar-sound').addEventListener('click', () => audio.toggleMute());
$('bar-player').addEventListener('click', changePlayer);
$('bar-full').addEventListener('click', () => {
  if (document.fullscreenElement) void document.exitFullscreen();
  else void document.documentElement.requestFullscreen().catch(() => undefined); // (a browser may refuse)
});

// --- Frame loop -----------------------------------------------------------------------------------------------------

const clock = new FrameClock(0.1);
function frame(now: number) {
  requestAnimationFrame(frame);
  const dt = clock.tick(now);
  if (!game || !race?.ready || !shown || results || picking) return;
  // Paused: the picture stands still, so draw only when something new arrived (the exact moment the host froze on).
  if (paused && drawn && !race.fresh) return;
  game.paused = paused;
  game.frame(paused ? race.behind : dt); // (a pause first lets the last few hundredths of a second play out)
  if (!drawn) {
    drawn = true;
    render();
  } else renderNote();
}
requestAnimationFrame(frame);

rememberInAddress();
render();
void connect();
void enableWakeLock(); // keep the laptop awake (some browsers want a click first, so ask again then)
window.addEventListener('pointerdown', () => void enableWakeLock(), { once: true });
if (import.meta.env.DEV) (window as unknown as { __screen?: unknown }).__screen = { get race() { return race; }, get link() { return link; } }; // debugging aid
