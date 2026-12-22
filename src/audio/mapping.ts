/**
 * Pure (no Web Audio) rules for "what should this game event sound like?".
 * Keeping this separate from the synth code means it can be unit-tested in
 * Node, where Web Audio does not exist.
 */
import type { WorldEvent } from '../sim/world';

/** Every one-shot sound the game can play. Each has a synth (synth.ts) and may be replaced by a sample file (samples.ts). */
export const SOUND_IDS = [
  'countdown', 'go', 'rocket', 'stall',
  'driftBlue', 'driftOrange', 'miniTurbo', 'boostPad', 'hop', 'land', 'trick',
  'slipStart', 'slipBoost', 'combo', 'perfect',
  'wall', 'bump',
  'itemBox', 'rouletteTick', 'itemGet',
  'useDash', 'useSlick', 'useRicochet', 'useSeeker', 'useNova', 'useJumble',
  'hit', 'hitNova', 'blocked', 'jumbled', 'itemDestroyed',
  'cannonFire', 'cannonLand', 'fall', 'drone',
  'lap', 'finalLap', 'finishWin', 'finish', 'resultsJingle',
  // Track hazards (wave 4). Only ever append to this list.
  'hazardWarn', 'geyser', 'bridgeBell', 'bridgeMove', 'gust', 'roller', 'hazardHit',
  // Items added later (Storm, Rocket; they replaced Magnet and Bumper). Only ever append to this list.
  'useStorm', 'useRocket', 'zap', 'squash',
  // Hazard hits with their own character (snowball, water). Only ever append to this list.
  'hitSnow', 'hitWater',
  // Acorn beetle bump (Autumn Speedway). Only ever append to this list.
  'hitBeetle',
  // Mushroom trampoline (Mushroom Valley). Only ever append to this list.
  'bounce',
  // Hunter and Decoy (and the Hunter's explosion). Only ever append to this list.
  'useHunter', 'useDecoy', 'hunterBlast',
  // Dino Park.
  'stomp', 'rexRoar', 'rexSnap', 'chirps', 'squawk',
  // Sip Kart.
  'useCheers',
] as const;
export type SoundId = (typeof SOUND_IDS)[number];

/**
 * Who a one-shot belongs to, most important first (see mixer.ts): 'top' = the race itself (countdown, GO, music
 * stingers), 'player' = a human's own kart, 'other' = a bot. 'other' sounds are budgeted and dropped first.
 */
export type CuePriority = 'top' | 'player' | 'other';

/** One sound to play: which, how loud (0..1, before the bus level), and a pitch multiplier. */
export interface Cue {
  id: SoundId;
  gain: number;
  rate: number;
  slot?: number;
  /** Missing = 'top'. */
  prio?: CuePriority;
}

/** What the mapper needs to know about the race. */
export interface MapContext {
  isHuman: (slot: number) => boolean;
  totalLaps: number;
}

/** Bots are heard, but quieter, so the humans' own karts stay in front. */
export const BOT_GAIN = 0.35;

/**
 * Sounds a BOT never makes: small chatter (hops, drift sparks, drafting, item pick-ups) and the race stingers that
 * only mean something for a person (a bot's lap / final-lap / finish jingle sounded like the player's own).
 * With 8-11 bots these were most of the one-shots and a reason the players' sounds cut out.
 */
export const BOT_SILENT: ReadonlySet<SoundId> = new Set<SoundId>([
  'hop', 'driftBlue', 'driftOrange', 'slipStart', 'combo', 'itemBox', 'itemGet', 'stall', 'perfect',
  'lap', 'finalLap', 'finish', 'finishWin', 'land',
]);

/** Loudness of a bot's ENGINE relative to a human's (much quieter than the one-shots: 12 engines add up fast). */
export const BOT_ENGINE_GAIN = 0.2;
/** How many bots (the nearest to a human) get their own engine voice; the rest share one pack rumble. */
export const MAX_BOT_VOICES = 3;

/** Bot engine loudness from its distance (m) to the nearest human kart: full up close, fading with distance. */
export function botEngineGain(dist: number | undefined): number {
  if (dist === undefined) return BOT_ENGINE_GAIN;
  return BOT_ENGINE_GAIN / (1 + Math.max(0, dist) / 20);
}

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

/** Loose view of the events: only the fields the mapper reads (so tests can pass plain objects). */
type Ev = WorldEvent | { kind: string; [k: string]: unknown };

/** Turn one sim event into zero or more sound cues. */
export function soundsForEvent(e: Ev, ctx: MapContext): Cue[] {
  const out = rawSoundsForEvent(e, ctx);
  // Bots: drop the chatter, and label the rest so the mixer can budget it.
  return out.filter((c) => c.prio !== 'other' || !BOT_SILENT.has(c.id));
}

/** Every cue an event would make, bots' chatter included (soundsForEvent filters it; tests compare the two). */
export function rawSoundsForEvent(e: Ev, ctx: MapContext): Cue[] {
  const ev = e as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
  const slot: number | undefined = typeof ev.slot === 'number' ? ev.slot : undefined;
  const human = slot !== undefined && ctx.isHuman(slot);
  const g = slot === undefined || human ? 1 : BOT_GAIN;
  const prio: CuePriority = slot === undefined ? 'top' : human ? 'player' : 'other';
  const cue = (id: SoundId, gain = 1, rate = 1): Cue => ({ id, gain: gain * g, rate, slot, prio });

  switch (e.kind) {
    case 'go':
      return [{ id: 'go', gain: 1, rate: 1 }];
    case 'startBoost':
      return [cue('rocket')];
    case 'perfectStart':
      return [cue('perfect')];
    case 'stall':
      return [cue('stall')];
    case 'slipCharge':
      // The event comes every tick while drafting: only the first tick (progress just above 0) makes a sound.
      return Number(ev.progress) > 0 && Number(ev.progress) < 0.015 ? [cue('slipStart', 0.5)] : [];
    case 'slipBoost':
      return [cue('slipBoost')];
    case 'combo':
      return [cue('combo')];
    case 'hop':
      return [cue('hop', 0.7)];
    case 'driftTier':
      return ev.tier === 1 ? [cue('driftBlue', 0.7)] : ev.tier === 2 ? [cue('driftOrange', 0.7)] : [];
    case 'miniTurbo':
      return [cue('miniTurbo', 0.8, ev.tier >= 2 ? 1.25 : 1)];
    case 'trick':
      return [cue('trick')];
    case 'trickBoost':
      return [cue('boostPad', 0.6, 1.2)];
    case 'boostPad':
      return [cue('boostPad')];
    case 'land': {
      const fall = Number(ev.fallSpeed) || 0;
      if (fall < 3) return []; // a drift-hop landing barely touches down
      return [cue('land', clamp01(fall / 14), 1.2 - clamp01(fall / 20) * 0.4)];
    }
    case 'wall': {
      const k = clamp01((Number(ev.impact) || 0) / 14);
      return k > 0 ? [cue('wall', 0.35 + 0.65 * k, 1.1 - k * 0.3)] : [];
    }
    case 'kart': {
      const k = clamp01((Number(ev.impact) || 0) / 10);
      return k > 0.1 ? [cue('bump', 0.3 + 0.7 * k)] : [];
    }
    case 'itemBox':
      return [cue('itemBox')];
    case 'itemGet':
      return [cue('itemGet')];
    case 'itemUse': {
      const map: Record<string, SoundId> = {
        dash: 'useDash', slick: 'useSlick', ricochet: 'useRicochet', seeker: 'useSeeker', nova: 'useNova', jumble: 'useJumble',
        storm: 'useStorm', rocket: 'useRocket', hunter: 'useHunter', decoy: 'useDecoy', cheers: 'useCheers',
      };
      const id = map[String(ev.id)];
      return id ? [cue(id)] : [];
    }
    case 'hit':
      // A Storm strike has its own "zap" sound (the `shrunk` event); no second spin-out sound on top.
      return ev.by === 'storm' ? [] : [cue(ev.by === 'nova' || ev.by === 'rocket' ? 'hitNova' : 'hit')];
    case 'blocked':
      return [cue('blocked')];
    case 'jumbled':
      return [cue('jumbled')];
    case 'shrunk':
      return [cue('zap')];
    case 'squashed':
      return [cue('squash')];
    case 'blast': {
      // Loud for the people involved (a human fired it or was its target), a distant bot sound otherwise.
      const mine = ctx.isHuman(Number(ev.attacker)) || (typeof ev.target === 'number' && ctx.isHuman(ev.target));
      const near = typeof ev.target === 'number' ? ev.target : Number(ev.attacker);
      return [mine ? { id: 'hunterBlast', gain: 1, rate: 1, slot: near, prio: 'player' } : { id: 'hunterBlast', gain: BOT_GAIN * 1.4, rate: 1, slot: near, prio: 'other' }];
    }
    case 'itemDestroyed':
      // Somewhere on the track (no owner): budgeted like a bot sound.
      return [{ id: 'itemDestroyed', gain: 0.45, rate: 1, prio: 'other' }];
    case 'bounce':
      return [cue('bounce')];
    case 'cannonFire':
      return [cue('cannonFire')];
    case 'cannonLand':
      return [cue('cannonLand')];
    case 'respawn':
      return [cue('fall'), cue('drone', 0.8)];
    case 'hazardWarn':
    case 'hazardFire':
      return hazardCues(ev, e.kind === 'hazardFire', ctx);
    case 'hazardHit':
      // Only the person who got hit hears the sizzle (bots being hit make no sound).
      return slot !== undefined && ctx.isHuman(slot) ? [cue(hazardHitSound(String(ev.type)))] : [];
    case 'lap': {
      // `lap` = the lap just completed; the next lap is the last one when lap + 1 === totalLaps.
      const out: Cue[] = [cue('lap')];
      if (ev.lap + 1 === ctx.totalLaps) out.push(cue('finalLap'));
      return out;
    }
    case 'finish':
      return [cue(ev.place === 1 ? 'finishWin' : 'finish')];
    default:
      return [];
  }
}

/**
 * Sounds of a hazard warning (`fire` = false) or going off (`fire` = true). They play only when a HUMAN kart is
 * near the hazard (the event's `near` list, within 150 m): nobody wants to hear lava from the other side of the map.
 * The cue's `slot` is that human, so the sound pans toward their viewport.
 */
function hazardCues(ev: Record<string, any>, fire: boolean, ctx: MapContext): Cue[] { // eslint-disable-line @typescript-eslint/no-explicit-any
  const near: number[] = Array.isArray(ev.near) ? ev.near : [];
  const human = near.find((s) => ctx.isHuman(s));
  if (human === undefined) return [];
  const id = hazardSound(String(ev.type), fire);
  return id ? [{ id, gain: 1, rate: 1, slot: human, prio: 'player' }] : [];
}

/** Which sound a hazard kind makes when it warns / fires. Null = silent at that moment. */
export function hazardSound(type: string, fire: boolean): SoundId | null {
  switch (type) {
    case 'geyser':
      return fire ? 'geyser' : 'hazardWarn'; // rumble and crackle, then the eruption
    case 'drawbridge':
      return fire ? 'bridgeMove' : 'bridgeBell'; // bell before it moves, machinery while it moves
    case 'gust':
      return fire ? null : 'gust'; // the rising whistle is the warning; the gust itself is already audible
    case 'roller':
      return fire ? null : 'roller'; // rumbling snowball
    case 'longneck':
      return fire ? 'stomp' : null; // every footfall near the road
    case 'rex':
      return fire ? 'rexSnap' : 'rexRoar';
    case 'herd':
      return fire ? null : 'chirps'; // they are about to break out of the ferns
    case 'escalator':
      return fire ? null : 'bridgeBell'; // Palm Plaza: a chime just before the escalators change direction
    default:
      return null;
  }
}

/** The sound a hazard makes when it HITS a kart: snow thud for the snowball, splash for the drawbridge (falling in the water), a hard-shell thud for the acorn beetle, sizzle (lava) otherwise. */
export function hazardHitSound(type: string): SoundId {
  switch (type) {
    case 'roller':
      return 'hitSnow';
    case 'drawbridge':
      return 'hitWater';
    case 'beetle':
      return 'hitBeetle'; // a hard shell: a dull wooden thud and a short rattle
    case 'longneck':
      return 'hitSnow'; // squashed or bounced off a foot: a dull thump
    case 'rex':
      return 'hitBeetle';
    case 'herd':
      return 'squawk';
    case 'swinger':
      return 'hitBeetle'; // a solid thud
    case 'car':
      return 'hitBeetle'; // Palm Plaza: a parked-lot car (a hard body thud)
    default:
      return 'hazardHit'; // geyser (lava); gusts only push, they never raise a hit
  }
}

/** Countdown number (3, 2, 1) -> beep cue; the pitch is the same for all three, GO is higher. */
export function countdownCue(n: number): Cue {
  return { id: 'countdown', gain: 1, rate: n <= 1 ? 1.12 : 1 };
}

// --- Continuous sounds ------------------------------------------------------

/** Per-kart numbers the engine loops read each frame. */
export interface KartAudioState {
  slot: number;
  human: boolean;
  /** Forward speed (m/s), signed. */
  speed: number;
  boosting: boolean;
  grounded: boolean;
  offroad?: boolean;
  /** Signed yaw rate, rad/s. */
  turn?: number;
  /** 0 = not drifting, 1 = drifting (no sparks), 2 = blue, 3 = orange. */
  drift: number;
  /** In a cannon, being carried back after a fall, or otherwise silent. */
  silent: boolean;
  /** Item roulette is spinning. */
  rolling: boolean;
  /** -1 (left of screen) .. 1 (right): a gentle stereo position. */
  pan: number;
  /** Bots: distance (m) to the nearest human kart (decides who gets an engine voice). Missing = unknown. */
  dist?: number;
}

export interface EngineParams {
  /** Fundamental pitch (Hz). */
  freq: number;
  /** Low-pass cutoff (Hz): opens as the engine revs. */
  cutoff: number;
  /** Output level 0..1 (before the bot/human scale). */
  gain: number;
  /** Amount of airy noise, 0..1. */
  noise: number;
}

/** Top speed used to normalise (m/s): normal max is 28, boosted/Nova go a bit higher. */
const REF_SPEED = 30;

/** Engine pitch/brightness/level from the kart's state. A small kart motor: buzzy, revs from ~60 to ~190 Hz. */
export function engineParams(s: Pick<KartAudioState, 'speed' | 'boosting' | 'grounded' | 'silent'>): EngineParams {
  const v = clamp01(Math.abs(s.speed) / REF_SPEED);
  const rev = Math.pow(v, 0.8);
  let freq = 62 + rev * 125;
  if (s.boosting) freq *= 1.18; // rev-up under boost
  if (!s.grounded) freq *= 1.1; // wheels spin free in the air
  return {
    freq,
    cutoff: 350 + rev * 1900 + (s.boosting ? 700 : 0),
    gain: s.silent ? 0 : 0.35 + rev * 0.5,
    noise: 0.15 + rev * 0.5,
  };
}

/** Drift squeal: level and pitch by drift tier (pitch steps up at blue, again at orange). */
export function squealParams(drift: number, speed: number): { gain: number; freq: number } {
  if (drift <= 0) return { gain: 0, freq: 1800 };
  const base = drift === 1 ? 1700 : drift === 2 ? 2100 : 2600;
  return { gain: clamp01(Math.abs(speed) / 20) * 0.5, freq: base };
}

/** Stereo position for a viewport rectangle in 0..1 screen space (centre of the rect, softened). */
export function panForRect(rect: { x: number; w: number }, screenW = 1): number {
  return ((rect.x + rect.w / 2) / screenW - 0.5) * 0.5;
}

// --- Which karts get an engine voice ----------------------------------------

export type VoiceKind = 'full' | 'lite' | 'pack';

/**
 * Decide each kart's engine voice: humans get a full voice, the `maxLite` bots nearest to a human get a lite
 * voice, every other bot is part of the shared pack rumble. `current` = last decision (slot -> kind): a bot that
 * already has a lite voice counts as 30% closer, so voices do not flip back and forth when two bots are level.
 * Pure function, so it can be unit-tested.
 */
export function planVoices(
  karts: Pick<KartAudioState, 'slot' | 'human' | 'dist'>[],
  current: ReadonlyMap<number, VoiceKind>,
  maxLite = MAX_BOT_VOICES,
): Map<number, VoiceKind> {
  const plan = new Map<number, VoiceKind>();
  const bots: { slot: number; score: number }[] = [];
  for (const k of karts) {
    if (k.human) plan.set(k.slot, 'full');
    else bots.push({ slot: k.slot, score: (k.dist ?? 1e6) * (current.get(k.slot) === 'lite' ? 0.7 : 1) });
  }
  bots.sort((a, b) => a.score - b.score || a.slot - b.slot);
  bots.forEach((b, i) => plan.set(b.slot, i < maxLite ? 'lite' : 'pack'));
  return plan;
}
