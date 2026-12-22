/**
 * All the one-shot sounds, built from oscillators and filtered noise with the
 * Web Audio API. Each function schedules a short burst of nodes starting at
 * time `t` and returns its length in seconds. The nodes stop themselves; once
 * they have finished they are garbage collected, so there is nothing to clean up.
 *
 * Web Audio in one paragraph: sound is a graph. A source node (an oscillator
 * or a buffer of noise) is connected through processing nodes (filter, gain =
 * volume) to a destination. Parameters like `gain.value` or `frequency` can be
 * scheduled to change over time (ramps), which is how we draw volume envelopes
 * and pitch sweeps.
 */
import type { SoundId } from './mapping';
import { midiToFreq, type VoiceName } from './sequencer';

/** What every synth function needs: the context, where to send sound, and a shared noise buffer. */
export interface SynthEnv {
  ctx: BaseAudioContext;
  out: AudioNode;
  noise: AudioBuffer;
}

const FLOOR = 0.0001; // exponential ramps cannot reach 0

interface ToneOpts {
  type?: OscillatorType;
  f0: number;
  /** End frequency (Hz); omit for a steady pitch. */
  f1?: number;
  dur: number;
  gain: number;
  /** Attack time (s). */
  a?: number;
  /** Low-pass cutoff (Hz) if you want it duller. */
  cutoff?: number;
  /** Vibrato: depth (Hz) and rate (Hz). */
  vib?: [number, number];
  /** Detune in cents. */
  detune?: number;
}

/** One oscillator with a pitch sweep and a plucky volume envelope. */
export function tone(env: SynthEnv, t: number, o: ToneOpts): void {
  const { ctx } = env;
  const osc = ctx.createOscillator();
  osc.type = o.type ?? 'sine';
  osc.frequency.setValueAtTime(Math.max(20, o.f0), t);
  if (o.f1 !== undefined) osc.frequency.exponentialRampToValueAtTime(Math.max(20, o.f1), t + o.dur);
  if (o.detune) osc.detune.value = o.detune;
  const g = ctx.createGain();
  const a = o.a ?? 0.005;
  g.gain.setValueAtTime(FLOOR, t);
  g.gain.linearRampToValueAtTime(Math.max(FLOOR, o.gain), t + a);
  g.gain.exponentialRampToValueAtTime(FLOOR, t + o.dur);
  let node: AudioNode = osc;
  if (o.cutoff) {
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = o.cutoff;
    osc.connect(f);
    node = f;
  }
  node.connect(g).connect(env.out);
  if (o.vib) {
    const lfo = ctx.createOscillator();
    lfo.frequency.value = o.vib[1];
    const depth = ctx.createGain();
    depth.gain.value = o.vib[0];
    lfo.connect(depth).connect(osc.frequency);
    lfo.start(t);
    lfo.stop(t + o.dur + 0.05);
  }
  osc.start(t);
  osc.stop(t + o.dur + 0.05);
}

interface NoiseOpts {
  dur: number;
  gain: number;
  filter?: BiquadFilterType;
  f0?: number;
  f1?: number;
  q?: number;
  /** Attack (s). */
  a?: number;
}

/** A burst of filtered noise with an optional filter sweep. */
export function noiseBurst(env: SynthEnv, t: number, o: NoiseOpts): void {
  const { ctx } = env;
  const src = ctx.createBufferSource();
  src.buffer = env.noise;
  src.loop = true;
  const f = ctx.createBiquadFilter();
  f.type = o.filter ?? 'bandpass';
  f.frequency.setValueAtTime(o.f0 ?? 1000, t);
  if (o.f1 !== undefined) f.frequency.exponentialRampToValueAtTime(Math.max(20, o.f1), t + o.dur);
  f.Q.value = o.q ?? 1;
  const g = ctx.createGain();
  const a = o.a ?? 0.004;
  g.gain.setValueAtTime(FLOOR, t);
  g.gain.linearRampToValueAtTime(Math.max(FLOOR, o.gain), t + a);
  g.gain.exponentialRampToValueAtTime(FLOOR, t + o.dur);
  src.connect(f).connect(g).connect(env.out);
  src.start(t, Math.random() * 1.5);
  src.stop(t + o.dur + 0.05);
}

/** Several notes: [frequency, start offset, length]. */
function notes(env: SynthEnv, t: number, list: [number, number, number][], type: OscillatorType, gain: number, cutoff?: number): void {
  for (const [f, s, d] of list) tone(env, t + s, { type, f0: f, dur: d, gain, cutoff });
}

type SynthFn = (env: SynthEnv, t: number, gain: number, rate: number) => number;

/** The synth for every SoundId. `gain` is 0..1, `rate` multiplies pitch. Returns the sound's length (s). */
export const SYNTHS: Record<SoundId, SynthFn> = {
  countdown: (e, t, g, r) => {
    tone(e, t, { type: 'square', f0: 440 * r, dur: 0.28, gain: 0.25 * g, cutoff: 3000 });
    tone(e, t, { type: 'sine', f0: 220 * r, dur: 0.28, gain: 0.3 * g });
    return 0.3;
  },
  go: (e, t, g) => {
    tone(e, t, { type: 'square', f0: 880, dur: 0.7, gain: 0.25 * g, cutoff: 4000, a: 0.01 });
    tone(e, t, { type: 'square', f0: 1320, dur: 0.7, gain: 0.15 * g, cutoff: 4000, a: 0.01 });
    tone(e, t, { type: 'sine', f0: 440, dur: 0.7, gain: 0.3 * g });
    return 0.75;
  },
  rocket: (e, t, g) => {
    noiseBurst(e, t, { dur: 0.7, gain: 0.5 * g, f0: 300, f1: 3500, q: 1.2, a: 0.05 });
    tone(e, t, { type: 'sawtooth', f0: 80, f1: 420, dur: 0.7, gain: 0.25 * g, cutoff: 1500, a: 0.05 });
    return 0.75;
  },
  stall: (e, t, g) => {
    // Sputtering: a few falling coughs.
    [0, 0.12, 0.26, 0.45].forEach((s, i) => tone(e, t + s, { type: 'sawtooth', f0: 130 - i * 20, f1: 50, dur: 0.1, gain: 0.3 * g, cutoff: 500 }));
    noiseBurst(e, t, { dur: 0.6, gain: 0.12 * g, filter: 'lowpass', f0: 600, f1: 150 });
    return 0.7;
  },
  driftBlue: (e, t, g) => {
    tone(e, t, { type: 'triangle', f0: 1400, f1: 2100, dur: 0.12, gain: 0.3 * g });
    noiseBurst(e, t, { dur: 0.1, gain: 0.2 * g, filter: 'highpass', f0: 5000 });
    return 0.15;
  },
  driftOrange: (e, t, g) => {
    tone(e, t, { type: 'triangle', f0: 1900, f1: 2900, dur: 0.14, gain: 0.3 * g });
    tone(e, t + 0.07, { type: 'triangle', f0: 2500, f1: 3500, dur: 0.12, gain: 0.25 * g });
    noiseBurst(e, t, { dur: 0.14, gain: 0.22 * g, filter: 'highpass', f0: 6000 });
    return 0.2;
  },
  miniTurbo: (e, t, g, r) => {
    noiseBurst(e, t, { dur: 0.4, gain: 0.45 * g, f0: 500 * r, f1: 2800 * r, q: 1.5 });
    tone(e, t, { type: 'sawtooth', f0: 150 * r, f1: 560 * r, dur: 0.4, gain: 0.22 * g, cutoff: 2000 });
    return 0.45;
  },
  boostPad: (e, t, g, r) => {
    tone(e, t, { type: 'sawtooth', f0: 220 * r, f1: 880 * r, dur: 0.35, gain: 0.22 * g, cutoff: 2500 });
    tone(e, t + 0.05, { type: 'square', f0: 330 * r, f1: 1320 * r, dur: 0.3, gain: 0.1 * g, cutoff: 3000 });
    noiseBurst(e, t, { dur: 0.35, gain: 0.25 * g, f0: 800, f1: 4000, q: 1 });
    return 0.4;
  },
  // Slipstream: a soft rising hush when the wake catches you, a whoosh when the slingshot fires.
  slipStart: (e, t, g) => {
    noiseBurst(e, t, { dur: 0.35, gain: 0.18 * g, f0: 900, f1: 2200, q: 0.8, a: 0.15 });
    return 0.4;
  },
  slipBoost: (e, t, g, r) => {
    noiseBurst(e, t, { dur: 0.5, gain: 0.5 * g, f0: 400 * r, f1: 4200 * r, q: 0.9, a: 0.03 });
    tone(e, t, { type: 'sine', f0: 300 * r, f1: 900 * r, dur: 0.3, gain: 0.15 * g });
    return 0.55;
  },
  // Style combo: a quick bright arpeggio (clearly different from the trick chime).
  combo: (e, t, g) => {
    notes(e, t, [[523, 0, 0.12], [659, 0.07, 0.12], [784, 0.14, 0.12], [1047, 0.21, 0.35]], 'square', 0.12 * g, 4000);
    notes(e, t, [[1047, 0.21, 0.35], [1319, 0.28, 0.4]], 'triangle', 0.18 * g);
    return 0.7;
  },
  // Perfect rocket start: a punchy two-note "ding-ding" over a burst.
  perfect: (e, t, g) => {
    notes(e, t, [[880, 0, 0.14], [1320, 0.1, 0.3]], 'triangle', 0.3 * g);
    noiseBurst(e, t, { dur: 0.25, gain: 0.2 * g, f0: 1500, f1: 5000 });
    return 0.5;
  },
  hop: (e, t, g) => {
    tone(e, t, { type: 'sine', f0: 280, f1: 620, dur: 0.12, gain: 0.35 * g });
    return 0.15;
  },
  land: (e, t, g, r) => {
    tone(e, t, { type: 'sine', f0: 140 * r, f1: 45, dur: 0.22, gain: 0.7 * g });
    noiseBurst(e, t, { dur: 0.14, gain: 0.35 * g, filter: 'lowpass', f0: 700, f1: 200 });
    return 0.25;
  },
  trick: (e, t, g) => {
    notes(e, t, [[660, 0, 0.12], [880, 0.05, 0.12], [1100, 0.1, 0.12], [1320, 0.15, 0.25]], 'triangle', 0.22 * g);
    noiseBurst(e, t + 0.15, { dur: 0.2, gain: 0.12 * g, filter: 'highpass', f0: 6000 });
    return 0.45;
  },
  wall: (e, t, g, r) => {
    noiseBurst(e, t, { dur: 0.25, gain: 0.55 * g, filter: 'lowpass', f0: 1200 * r, f1: 200, q: 0.7 });
    tone(e, t, { type: 'sine', f0: 100 * r, f1: 40, dur: 0.22, gain: 0.6 * g });
    return 0.3;
  },
  bump: (e, t, g) => {
    tone(e, t, { type: 'sine', f0: 170, f1: 70, dur: 0.15, gain: 0.5 * g });
    noiseBurst(e, t, { dur: 0.08, gain: 0.25 * g, f0: 1500, q: 1 });
    return 0.2;
  },
  itemBox: (e, t, g) => {
    tone(e, t, { type: 'sine', f0: 700, f1: 1500, dur: 0.18, gain: 0.3 * g });
    tone(e, t + 0.08, { type: 'sine', f0: 1050, f1: 2100, dur: 0.2, gain: 0.25 * g });
    return 0.3;
  },
  rouletteTick: (e, t, g, r) => {
    tone(e, t, { type: 'square', f0: 1000 * r, dur: 0.03, gain: 0.12 * g, cutoff: 3500 });
    return 0.05;
  },
  itemGet: (e, t, g) => {
    notes(e, t, [[523, 0, 0.15], [659, 0.07, 0.15], [784, 0.14, 0.15], [1047, 0.21, 0.35]], 'triangle', 0.3 * g);
    return 0.6;
  },
  useDash: (e, t, g) => {
    noiseBurst(e, t, { dur: 0.45, gain: 0.45 * g, f0: 400, f1: 3500, q: 1.2 });
    tone(e, t, { type: 'sawtooth', f0: 160, f1: 700, dur: 0.4, gain: 0.2 * g, cutoff: 2200 });
    return 0.5;
  },
  useSlick: (e, t, g) => {
    // The Peel: a wet "splat" (noise through a falling low-pass) with two wobbling, squelchy blips on top.
    noiseBurst(e, t, { dur: 0.22, gain: 0.35 * g, filter: 'lowpass', f0: 1500, f1: 250, q: 3 });
    tone(e, t, { type: 'sine', f0: 260, f1: 90, dur: 0.2, gain: 0.4 * g });
    tone(e, t + 0.02, { type: 'triangle', f0: 520, f1: 180, dur: 0.18, gain: 0.22 * g, vib: [45, 30] });
    tone(e, t + 0.1, { type: 'sine', f0: 380, f1: 140, dur: 0.14, gain: 0.18 * g, vib: [40, 36] });
    return 0.3;
  },
  useRicochet: (e, t, g) => {
    tone(e, t, { type: 'square', f0: 1100, f1: 320, dur: 0.16, gain: 0.25 * g, cutoff: 3500 });
    noiseBurst(e, t, { dur: 0.05, gain: 0.2 * g, filter: 'highpass', f0: 3000 });
    return 0.2;
  },
  useSeeker: (e, t, g) => {
    tone(e, t, { type: 'sine', f0: 500, f1: 1600, dur: 0.3, gain: 0.3 * g, vib: [60, 22] });
    tone(e, t + 0.28, { type: 'triangle', f0: 1800, dur: 0.12, gain: 0.2 * g });
    return 0.42;
  },
  useNova: (e, t, g) => {
    notes(e, t, [[262, 0, 0.5], [330, 0.04, 0.5], [392, 0.08, 0.5], [523, 0.12, 0.6]], 'sawtooth', 0.12 * g, 2500);
    tone(e, t, { type: 'sine', f0: 300, f1: 1400, dur: 0.6, gain: 0.3 * g });
    noiseBurst(e, t + 0.1, { dur: 0.6, gain: 0.18 * g, filter: 'highpass', f0: 4000 });
    return 0.75;
  },
  useJumble: (e, t, g) => {
    noiseBurst(e, t, { dur: 0.5, gain: 0.35 * g, filter: 'highpass', f0: 2500, q: 0.7 });
    tone(e, t, { type: 'sine', f0: 240, f1: 180, dur: 0.5, gain: 0.25 * g, vib: [50, 14] });
    return 0.55;
  },
  useStorm: (e, t, g) => {
    // A dark cloud rolling in: low rumbling thunder (noise through a falling low-pass, sub-bass underneath) and a distant crackle.
    noiseBurst(e, t, { dur: 1.1, gain: 0.5 * g, filter: 'lowpass', f0: 700, f1: 80, q: 0.8, a: 0.12 });
    tone(e, t, { type: 'sine', f0: 70, f1: 32, dur: 1.0, gain: 0.55 * g, a: 0.1 });
    tone(e, t + 0.05, { type: 'sawtooth', f0: 110, f1: 55, dur: 0.9, gain: 0.12 * g, cutoff: 500, vib: [10, 17] });
    noiseBurst(e, t + 0.35, { dur: 0.12, gain: 0.25 * g, filter: 'highpass', f0: 3500 });
    return 1.15;
  },
  useCheers: (e, t, g) => {
    // Two glasses: a bright double clink that rings, then a small gulp-gulp.
    for (const [d, f] of [[0, 2350], [0.05, 3120], [0.05, 4710]]) tone(e, t + d, { type: 'sine', f0: f, f1: f * 0.995, dur: 0.7, gain: 0.16 * g });
    for (const d of [0.55, 0.78]) tone(e, t + d, { type: 'sine', f0: 170, f1: 420, dur: 0.12, gain: 0.35 * g });
    return 1.1;
  },
  useRocket: (e, t, g) => {
    // Ignition: a hiss that climbs into a roar, a rising saw sweep, and a deep thump as the capsule closes round the kart.
    tone(e, t, { type: 'sine', f0: 120, f1: 40, dur: 0.25, gain: 0.55 * g });
    noiseBurst(e, t + 0.05, { dur: 1.0, gain: 0.5 * g, f0: 250, f1: 4200, q: 0.9, a: 0.25 });
    tone(e, t + 0.05, { type: 'sawtooth', f0: 70, f1: 520, dur: 0.9, gain: 0.22 * g, cutoff: 1800, a: 0.1, vib: [14, 30] });
    tone(e, t + 0.5, { type: 'square', f0: 330, f1: 660, dur: 0.4, gain: 0.08 * g, cutoff: 3000 });
    return 1.1;
  },
  zap: (e, t, g) => {
    // The bolt: a sharp crack, a burst of crackling and a falling buzz as the kart shrinks.
    noiseBurst(e, t, { dur: 0.09, gain: 0.55 * g, filter: 'highpass', f0: 2500, q: 0.7 });
    [0.03, 0.09, 0.15, 0.22].forEach((s, i) => noiseBurst(e, t + s, { dur: 0.05, gain: (0.3 - i * 0.04) * g, filter: 'bandpass', f0: 3500 - i * 500, q: 2 }));
    tone(e, t, { type: 'sawtooth', f0: 1600, f1: 140, dur: 0.45, gain: 0.25 * g, cutoff: 3000, vib: [120, 40] });
    tone(e, t, { type: 'sine', f0: 90, f1: 40, dur: 0.3, gain: 0.5 * g });
    return 0.5;
  },
  squash: (e, t, g) => {
    // Flattened: a wet squelch with a squeaky pitch drop and a dull thump.
    tone(e, t, { type: 'sine', f0: 140, f1: 45, dur: 0.18, gain: 0.55 * g });
    tone(e, t, { type: 'triangle', f0: 900, f1: 180, dur: 0.22, gain: 0.25 * g, vib: [60, 30] });
    noiseBurst(e, t, { dur: 0.1, gain: 0.3 * g, filter: 'lowpass', f0: 1800, f1: 300, q: 2 });
    return 0.25;
  },
  hit: (e, t, g) => {
    // Spun out: a falling, wobbling whistle plus a thump.
    tone(e, t, { type: 'sawtooth', f0: 700, f1: 120, dur: 0.7, gain: 0.25 * g, cutoff: 1800, vib: [80, 16] });
    tone(e, t, { type: 'sine', f0: 120, f1: 45, dur: 0.25, gain: 0.55 * g });
    noiseBurst(e, t, { dur: 0.15, gain: 0.3 * g, f0: 1200, q: 0.8 });
    return 0.75;
  },
  hitNova: (e, t, g) => {
    noiseBurst(e, t, { dur: 0.3, gain: 0.5 * g, filter: 'lowpass', f0: 2500, f1: 200 });
    tone(e, t, { type: 'square', f0: 330, f1: 70, dur: 0.35, gain: 0.3 * g, cutoff: 1500 });
    tone(e, t, { type: 'sine', f0: 100, f1: 35, dur: 0.3, gain: 0.6 * g });
    return 0.4;
  },
  blocked: (e, t, g) => {
    tone(e, t, { type: 'triangle', f0: 1800, dur: 0.18, gain: 0.3 * g });
    tone(e, t, { type: 'triangle', f0: 2700, dur: 0.12, gain: 0.2 * g });
    noiseBurst(e, t, { dur: 0.04, gain: 0.25 * g, filter: 'highpass', f0: 4000 });
    return 0.22;
  },
  jumbled: (e, t, g) => {
    // Woozy: two slightly detuned sines wobbling down.
    tone(e, t, { type: 'sine', f0: 520, f1: 330, dur: 0.6, gain: 0.25 * g, vib: [40, 9] });
    tone(e, t, { type: 'sine', f0: 540, f1: 340, dur: 0.6, gain: 0.2 * g, vib: [40, 11] });
    return 0.65;
  },
  itemDestroyed: (e, t, g) => {
    noiseBurst(e, t, { dur: 0.15, gain: 0.35 * g, f0: 2000, q: 0.8 });
    tone(e, t, { type: 'square', f0: 600, f1: 200, dur: 0.1, gain: 0.15 * g, cutoff: 2500 });
    return 0.2;
  },
  // Hunter launch: a rising, fluttering whine (wings) that climbs away.
  useHunter: (e, t, g) => {
    tone(e, t, { type: 'sawtooth', f0: 260, f1: 1500, dur: 0.55, gain: 0.22 * g, cutoff: 3000, vib: [60, 28] });
    tone(e, t + 0.05, { type: 'triangle', f0: 520, f1: 2400, dur: 0.45, gain: 0.14 * g });
    noiseBurst(e, t, { dur: 0.25, gain: 0.2 * g, filter: 'bandpass', f0: 1800, f1: 4200, q: 1.2 });
    return 0.55;
  },
  // Decoy dropped: a sly two-note "plink" with a squeaky pitch drop (a fake box).
  useDecoy: (e, t, g) => {
    tone(e, t, { type: 'square', f0: 700, f1: 520, dur: 0.1, gain: 0.16 * g, cutoff: 2600 });
    tone(e, t + 0.09, { type: 'square', f0: 440, f1: 300, dur: 0.16, gain: 0.16 * g, cutoff: 2000 });
    noiseBurst(e, t, { dur: 0.05, gain: 0.15 * g, filter: 'highpass', f0: 3500 });
    return 0.28;
  },
  // Hunter explosion: a deep boom, a violet crackle and a falling whistle of debris.
  hunterBlast: (e, t, g) => {
    tone(e, t, { type: 'sine', f0: 150, f1: 30, dur: 0.7, gain: 0.95 * g });
    noiseBurst(e, t, { dur: 0.8, gain: 0.75 * g, filter: 'lowpass', f0: 3200, f1: 120, q: 0.8 });
    tone(e, t, { type: 'sawtooth', f0: 900, f1: 120, dur: 0.5, gain: 0.2 * g, cutoff: 2200 });
    tone(e, t + 0.1, { type: 'triangle', f0: 1800, f1: 400, dur: 0.6, gain: 0.12 * g, vib: [80, 24] });
    return 0.85;
  },
  // Mushroom trampoline: a springy "boing": a low sine that leaps up, a squeaky overtone and a wobbling tail.
  bounce: (e, t, g) => {
    tone(e, t, { type: 'sine', f0: 140, f1: 640, dur: 0.26, gain: 0.55 * g });
    tone(e, t + 0.02, { type: 'triangle', f0: 320, f1: 1280, dur: 0.18, gain: 0.16 * g });
    tone(e, t + 0.14, { type: 'sine', f0: 560, f1: 310, dur: 0.32, gain: 0.2 * g });
    tone(e, t + 0.3, { type: 'sine', f0: 430, f1: 260, dur: 0.25, gain: 0.1 * g });
    noiseBurst(e, t, { dur: 0.08, gain: 0.14 * g, filter: 'highpass', f0: 3000 });
    return 0.5;
  },
  cannonFire: (e, t, g) => {
    noiseBurst(e, t, { dur: 0.7, gain: 0.7 * g, filter: 'lowpass', f0: 1800, f1: 90, q: 0.7 });
    tone(e, t, { type: 'sine', f0: 130, f1: 28, dur: 0.6, gain: 0.8 * g });
    tone(e, t + 0.05, { type: 'sawtooth', f0: 400, f1: 900, dur: 0.5, gain: 0.1 * g, cutoff: 1500 });
    return 0.75;
  },
  cannonLand: (e, t, g) => {
    tone(e, t, { type: 'sine', f0: 110, f1: 35, dur: 0.4, gain: 0.8 * g });
    noiseBurst(e, t, { dur: 0.3, gain: 0.5 * g, filter: 'lowpass', f0: 800, f1: 150 });
    return 0.45;
  },
  fall: (e, t, g) => {
    tone(e, t, { type: 'sine', f0: 900, f1: 120, dur: 0.8, gain: 0.35 * g });
    tone(e, t, { type: 'triangle', f0: 600, f1: 80, dur: 0.8, gain: 0.2 * g });
    return 0.85;
  },
  drone: (e, t, g) => {
    // The rescue drone: a buzzing rotor that fades in and out over ~2 s.
    const { ctx } = e;
    const dur = 2.2;
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(80, t);
    osc.frequency.linearRampToValueAtTime(95, t + dur);
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 700;
    const am = ctx.createGain();
    am.gain.value = 0.6;
    const lfo = ctx.createOscillator(); // rotor flutter
    lfo.frequency.value = 22;
    const depth = ctx.createGain();
    depth.gain.value = 0.4;
    lfo.connect(depth).connect(am.gain);
    const g2 = ctx.createGain();
    g2.gain.setValueAtTime(FLOOR, t);
    g2.gain.linearRampToValueAtTime(0.25 * g, t + 0.3);
    g2.gain.setValueAtTime(0.25 * g, t + dur - 0.5);
    g2.gain.exponentialRampToValueAtTime(FLOOR, t + dur);
    osc.connect(f).connect(am).connect(g2).connect(e.out);
    osc.start(t);
    lfo.start(t);
    osc.stop(t + dur + 0.05);
    lfo.stop(t + dur + 0.05);
    noiseBurst(e, t, { dur, gain: 0.08 * g, f0: 900, q: 2, a: 0.3 });
    return dur;
  },
  lap: (e, t, g) => {
    notes(e, t, [[880, 0, 0.2], [1175, 0.12, 0.35]], 'triangle', 0.35 * g);
    return 0.5;
  },
  finalLap: (e, t, g) => {
    // A short rising sting that ends on a held, bright chord.
    notes(e, t, [[392, 0, 0.12], [494, 0.1, 0.12], [587, 0.2, 0.12], [784, 0.3, 0.12]], 'square', 0.16 * g, 3500);
    notes(e, t + 0.45, [[784, 0, 0.7], [988, 0, 0.7], [1175, 0, 0.7]], 'sawtooth', 0.1 * g, 3000);
    return 1.2;
  },
  finishWin: (e, t, g) => {
    const seq: [number, number, number][] = [[523, 0, 0.14], [523, 0.16, 0.14], [523, 0.32, 0.14], [659, 0.48, 0.3], [784, 0.8, 0.14], [1047, 0.96, 0.9]];
    notes(e, t, seq, 'square', 0.16 * g, 3500);
    notes(e, t, seq.map(([f, s, d]) => [f / 2, s, d] as [number, number, number]), 'sawtooth', 0.12 * g, 1800);
    notes(e, t + 0.96, [[1319, 0, 0.9], [1568, 0, 0.9]], 'triangle', 0.15 * g);
    return 2;
  },
  finish: (e, t, g) => {
    notes(e, t, [[392, 0, 0.18], [330, 0.2, 0.18], [262, 0.4, 0.6]], 'square', 0.14 * g, 2500);
    notes(e, t + 0.4, [[330, 0, 0.6], [392, 0, 0.6]], 'triangle', 0.15 * g);
    return 1.1;
  },
  resultsJingle: (e, t, g) => {
    notes(e, t, [[523, 0, 0.2], [659, 0.12, 0.2], [784, 0.24, 0.2], [1047, 0.36, 0.2], [1319, 0.48, 0.7]], 'triangle', 0.3 * g);
    return 1.3;
  },

  // --- Track hazards ---------------------------------------------------------
  hazardWarn: (e, t, g) => {
    // Geyser warning: a deep rumble that grows, a hiss of steam and a few crackles of sparks.
    // (Levels: the layers add up, so each stays well under 0.5 to keep the sum below the cannon boom.)
    noiseBurst(e, t, { dur: 1.5, gain: 0.4 * g, filter: 'lowpass', f0: 90, f1: 220, q: 1, a: 0.5 });
    tone(e, t, { type: 'sine', f0: 48, f1: 70, dur: 1.5, gain: 0.4 * g, a: 0.6 });
    noiseBurst(e, t + 0.2, { dur: 1.3, gain: 0.12 * g, filter: 'highpass', f0: 3500, a: 0.7 });
    for (const [off, f] of [[0.35, 2600], [0.7, 3300], [0.95, 2900], [1.15, 3600], [1.3, 3100]]) {
      noiseBurst(e, t + off, { dur: 0.04, gain: 0.2 * g, f0: f, q: 3 });
    }
    return 1.55;
  },
  geyser: (e, t, g) => {
    // Eruption: a boom, then a roaring whoosh that fades as the column falls.
    tone(e, t, { type: 'sine', f0: 110, f1: 34, dur: 0.7, gain: 0.65 * g }); // was 0.8 + 0.6 + 0.35 = clipping-prone on the boom
    noiseBurst(e, t, { dur: 1.2, gain: 0.45 * g, f0: 500, f1: 2200, q: 0.8, a: 0.06 });
    noiseBurst(e, t + 0.4, { dur: 0.8, gain: 0.3 * g, filter: 'lowpass', f0: 1500, f1: 250 });
    return 1.25;
  },
  bridgeBell: (e, t, g) => {
    // Two-tone warning bell, ding-dong three times (each note has a bright overtone).
    for (let i = 0; i < 3; i++) {
      const o = i * 0.55;
      tone(e, t + o, { type: 'sine', f0: 880, dur: 0.45, gain: 0.3 * g });
      tone(e, t + o, { type: 'sine', f0: 2110, dur: 0.3, gain: 0.1 * g });
      tone(e, t + o + 0.25, { type: 'sine', f0: 660, dur: 0.5, gain: 0.3 * g });
      tone(e, t + o + 0.25, { type: 'sine', f0: 1580, dur: 0.3, gain: 0.1 * g });
    }
    return 1.9;
  },
  bridgeMove: (e, t, g) => {
    // Heavy machinery: a low grinding hum with a clank at the start and a thud at the end.
    tone(e, t, { type: 'sawtooth', f0: 52, f1: 66, dur: 1.5, gain: 0.22 * g, cutoff: 280, a: 0.2 });
    noiseBurst(e, t, { dur: 1.5, gain: 0.3 * g, filter: 'lowpass', f0: 260, q: 1, a: 0.3 });
    tone(e, t, { type: 'square', f0: 300, f1: 180, dur: 0.12, gain: 0.2 * g, cutoff: 1500 });
    tone(e, t + 1.4, { type: 'sine', f0: 90, f1: 35, dur: 0.3, gain: 0.5 * g });
    return 1.7;
  },
  gust: (e, t, g) => {
    // Wind whistle that rises and swells.
    noiseBurst(e, t, { dur: 1.6, gain: 0.35 * g, f0: 500, f1: 1500, q: 7, a: 0.9 });
    noiseBurst(e, t, { dur: 1.6, gain: 0.15 * g, filter: 'highpass', f0: 2200, a: 0.9 });
    return 1.65;
  },
  roller: (e, t, g) => {
    // A heavy snowball rolling closer: a rumble that swells with a few low bumps.
    noiseBurst(e, t, { dur: 1.6, gain: 0.3 * g, filter: 'lowpass', f0: 140, f1: 320, q: 1, a: 0.7 }); // four balls warn close together: keep each modest
    for (const o of [0.2, 0.55, 0.85, 1.1, 1.3]) tone(e, t + o, { type: 'sine', f0: 70, f1: 40, dur: 0.18, gain: 0.3 * g });
    return 1.65;
  },
  hazardHit: (e, t, g) => {
    // Burned by lava: a thump and a sizzle.
    tone(e, t, { type: 'sine', f0: 160, f1: 45, dur: 0.35, gain: 0.6 * g });
    noiseBurst(e, t, { dur: 0.5, gain: 0.3 * g, filter: 'highpass', f0: 1800, a: 0.01 });
    noiseBurst(e, t, { dur: 0.3, gain: 0.25 * g, f0: 700, f1: 200, q: 1 });
    return 0.55;
  },
  hitSnow: (e, t, g) => {
    // Flattened by a snowball: a dull "whump", a soft poof of snow and a few crunchy crumbs (no sizzle, no whistle).
    tone(e, t, { type: 'sine', f0: 120, f1: 45, dur: 0.3, gain: 0.55 * g });
    noiseBurst(e, t, { dur: 0.45, gain: 0.35 * g, filter: 'lowpass', f0: 1100, f1: 180, q: 0.7, a: 0.01 });
    for (const [off, f] of [[0.04, 3200], [0.1, 2600], [0.17, 3600]]) noiseBurst(e, t + off, { dur: 0.05, gain: 0.15 * g, f0: f, q: 2 });
    return 0.5;
  },
  hitWater: (e, t, g) => {
    // Splash: a bright whoosh of spray that sweeps down, a deep "bloop", then a few droplets plinking back.
    noiseBurst(e, t, { dur: 0.55, gain: 0.4 * g, f0: 3200, f1: 700, q: 0.9, a: 0.02 });
    tone(e, t, { type: 'sine', f0: 380, f1: 110, dur: 0.3, gain: 0.45 * g });
    for (const [off, f] of [[0.18, 1500], [0.28, 1900], [0.4, 1300]]) tone(e, t + off, { type: 'sine', f0: f, f1: f * 0.6, dur: 0.08, gain: 0.12 * g });
    return 0.6;
  },
  hitBeetle: (e, t, g) => {
    // Bounced off a big hard shell: a low wooden "thok" (short pitch drop), a knock one octave up, a dry click of
    // shell on bumper and a quick rattle of the little legs / wobbling shell. No sizzle, no whistle.
    tone(e, t, { type: 'sine', f0: 190, f1: 70, dur: 0.22, gain: 0.6 * g });
    tone(e, t, { type: 'triangle', f0: 380, f1: 210, dur: 0.1, gain: 0.25 * g, cutoff: 1800 });
    noiseBurst(e, t, { dur: 0.05, gain: 0.3 * g, f0: 2400, q: 3, a: 0.002 });
    for (const [off, f] of [[0.09, 1500], [0.14, 1900], [0.2, 1300], [0.25, 1700]]) noiseBurst(e, t + off, { dur: 0.03, gain: 0.1 * g, f0: f, q: 4 });
    return 0.4;
  },
  stomp: (e, t, g) => {
    // A foot the size of a car: a sub-bass drop, a dull slap of earth and gravel settling.
    tone(e, t, { type: 'sine', f0: 78, f1: 26, dur: 0.5, gain: 0.7 * g });
    noiseBurst(e, t, { dur: 0.22, gain: 0.35 * g, filter: 'lowpass', f0: 420, f1: 90, q: 0.8, a: 0.004 });
    noiseBurst(e, t + 0.08, { dur: 0.35, gain: 0.08 * g, f0: 1900, f1: 900, q: 1 });
    return 0.6;
  },
  rexRoar: (e, t, g) => {
    // Three growling layers that swell, crack upwards and fall away, with breath on top.
    for (const [f, d] of [[92, 0], [97, 0.02], [139, 0.05]]) {
      tone(e, t + d, { type: 'sawtooth', f0: f * 0.8, f1: f * 1.9, dur: 0.42, gain: 0.2 * g, cutoff: 900, a: 0.1 });
      tone(e, t + d + 0.38, { type: 'sawtooth', f0: f * 1.9, f1: f * 0.62, dur: 0.85, gain: 0.22 * g, cutoff: 760 });
    }
    noiseBurst(e, t + 0.05, { dur: 1.2, gain: 0.3 * g, f0: 520, f1: 240, q: 1.6, a: 0.25 });
    // A fast flutter in the throat.
    for (let i = 0; i < 9; i++) noiseBurst(e, t + 0.2 + i * 0.085, { dur: 0.05, gain: 0.13 * g, filter: 'lowpass', f0: 700, q: 2 });
    return 1.3;
  },
  rexSnap: (e, t, g) => {
    // Jaws: a rush of air, then teeth.
    noiseBurst(e, t, { dur: 0.16, gain: 0.22 * g, f0: 300, f1: 1500, q: 1, a: 0.08 });
    noiseBurst(e, t + 0.15, { dur: 0.05, gain: 0.5 * g, f0: 1700, q: 2, a: 0.001 });
    tone(e, t + 0.15, { type: 'sine', f0: 150, f1: 42, dur: 0.32, gain: 0.55 * g });
    return 0.5;
  },
  chirps: (e, t, g) => {
    // A pack calling to each other in the ferns.
    for (const [o, f] of [[0, 1250], [0.13, 1500], [0.24, 1180], [0.42, 1650], [0.52, 1350], [0.7, 1750]]) tone(e, t + o, { type: 'triangle', f0: f, f1: f * 1.45, dur: 0.075, gain: 0.2 * g });
    return 0.8;
  },
  squawk: (e, t, g) => {
    tone(e, t, { type: 'sawtooth', f0: 900, f1: 420, dur: 0.18, gain: 0.22 * g, cutoff: 2600 });
    tone(e, t, { type: 'sine', f0: 170, f1: 70, dur: 0.16, gain: 0.4 * g });
    return 0.3;
  },
};

// --- Music voices ------------------------------------------------------------

export interface MusicStyle {
  leadWave: OscillatorType;
}

interface NoteOpts {
  /** Oscillators layered for this note: waveform, detune (cents) and relative level. */
  waves: { type: OscillatorType; spectrum?: PeriodicWave; detune?: number; level?: number; octave?: number }[];
  f: number;
  /** Time the key is held (s); the sound then rings out for the release time. */
  dur: number;
  /** Peak level. */
  gain: number;
  /** Attack (s): a short ramp up avoids a click at the start. */
  a: number;
  /** Fraction of the peak held while the key is down (1 = organ-like, 0.3 = plucky). */
  sustain: number;
  /** Time constant (s) of the fall from the peak to the sustain level. */
  decay: number;
  /** Release time constant (s): the smooth fade after the key is let go. */
  release: number;
  /** Low-pass cutoff (Hz); with `sweep` > 1 it starts that many times higher and closes (a "pluck" or "wah"). */
  cutoff: number;
  sweep?: number;
  /** Vibrato [depth Hz, rate Hz]. */
  vib?: [number, number];
}

/**
 * One musical note with a proper envelope. A note is: some oscillators -> low-pass filter -> gain (the envelope).
 * The envelope is ADSR-like: Attack (ramp up), Decay (fall to the sustain level), Sustain (held), Release (fade out).
 * `setTargetAtTime` gives exponential glides which sound natural and never jump, so there are no clicks.
 * Everything is scheduled in advance on the audio clock; the nodes stop themselves and are garbage collected.
 */
function note(env: SynthEnv, t: number, o: NoteOpts): void {
  const { ctx } = env;
  const g = ctx.createGain();
  const hold = Math.max(o.dur, o.a + 0.02);
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(o.gain, t + o.a);
  g.gain.setTargetAtTime(o.gain * o.sustain, t + o.a, o.decay);
  g.gain.setTargetAtTime(0, t + hold, o.release);
  const end = t + hold + o.release * 6;

  const f = ctx.createBiquadFilter();
  f.type = 'lowpass';
  f.Q.value = 0.7;
  if (o.sweep && o.sweep > 1) {
    f.frequency.setValueAtTime(Math.min(12000, o.cutoff * o.sweep), t);
    f.frequency.setTargetAtTime(o.cutoff, t, 0.09);
  } else f.frequency.value = o.cutoff;
  f.connect(g).connect(env.out);

  let vibDepth: GainNode | null = null;
  if (o.vib) {
    const lfo = ctx.createOscillator();
    lfo.frequency.value = o.vib[1];
    vibDepth = ctx.createGain();
    // Vibrato fades in after the note starts (like a singer), instead of wobbling from the first instant.
    vibDepth.gain.setValueAtTime(0, t);
    vibDepth.gain.linearRampToValueAtTime(o.vib[0], t + Math.min(0.25, hold));
    lfo.connect(vibDepth);
    lfo.start(t);
    lfo.stop(end);
  }
  for (const w of o.waves) {
    const osc = ctx.createOscillator();
    if (w.spectrum) osc.setPeriodicWave(w.spectrum);
    else osc.type = w.type;
    osc.frequency.value = o.f * Math.pow(2, w.octave ?? 0);
    if (w.detune) osc.detune.value = w.detune;
    if (vibDepth) vibDepth.connect(osc.frequency);
    if (w.level !== undefined && w.level !== 1) {
      const lg = ctx.createGain();
      lg.gain.value = w.level;
      osc.connect(lg).connect(f);
    } else osc.connect(f);
    osc.start(t);
    osc.stop(end);
  }
}

// Band-limited overtone recipes. One wavetable per context and instrument.
const spectra = {
  triangle: [0, 1, .36, .1, .04, .12], // electric keys
  sawtooth: [0, 1, .62, .44, .26, .19, .09, .07, .04], // brass
  square: [0, 1, .08, .49, .04, .23, 0, .09], // reed
  sine: [0, 1, .09, .12, .22, 0, 0, .035], // glass
  custom: [0, 1, .54, .26, .12, .07], // bass
};
const tables = new WeakMap<BaseAudioContext, Map<OscillatorType, PeriodicWave>>();
function timbre(ctx: BaseAudioContext, key: OscillatorType) {
  let map = tables.get(ctx);
  if (!map) tables.set(ctx, map = new Map());
  let wave = map.get(key);
  if (!wave) {
    const amps = new Float32Array(spectra[key]);
    wave = ctx.createPeriodicWave(new Float32Array(amps.length), amps);
    map.set(key, wave);
  }
  return wave;
}

/** Play one drum hit or note of the background music. `dur` is in seconds. */
export function musicNote(env: SynthEnv, t: number, voice: VoiceName, midi: number, dur: number, style: MusicStyle, step = 0, finale = false): void {
  const accent = step % 4 === 0 ? 1 : step % 2 === 0 ? .86 : .68;
  if (env.ctx.createStereoPanner && (voice === 'arp' || voice === 'pad' || voice === 'hat')) {
    const pan = env.ctx.createStereoPanner();
    pan.pan.value = voice === 'hat' ? -.19 : voice === 'arp' ? .32 : midi % 2 ? -.27 : .21;
    pan.connect(env.out);
    env = { ...env, out: pan };
  }
  const f = midiToFreq(midi);
  switch (voice) {
    case 'kick':
      // A sine that drops fast in pitch = the "thump"; the short click on top gives it definition.
      tone(env, t, { f0: 140, f1: 44, dur: 0.18, gain: 0.7 });
      noiseBurst(env, t, { dur: 0.012, gain: 0.08, f0: 2500, q: 0.7, a: 0.001 });
      break;
    case 'snare':
      noiseBurst(env, t, { dur: 0.14, gain: 0.25 * accent, f0: 2350, q: 0.7 });
      tone(env, t, { type: 'triangle', f0: 210, f1: 130, dur: 0.09, gain: 0.22 });
      break;
    case 'hat':
      noiseBurst(env, t, { dur: 0.035, gain: 0.066 * accent, filter: 'highpass', f0: 7100 });
      break;
    case 'openHat':
      noiseBurst(env, t, { dur: 0.14, gain: 0.064, filter: 'highpass', f0: 6700 });
      break;
    case 'bass':
      note(env, t, {
        waves: [{ type: 'custom', spectrum: timbre(env.ctx, 'custom') }, {type:'sine', level:.32}],
        f, dur: dur * .79, gain: .39 * accent, a: .005, sustain: .57, decay: .105, release: .034, cutoff: 370, sweep: 4,
      });
      break;
    case 'lead': {
      const soft = style.leadWave === 'triangle' || style.leadWave === 'sine';
      note(env, t, {
        waves: [{ type: 'custom', spectrum: timbre(env.ctx, style.leadWave) },
          { type: 'sine', octave: 1, detune: 4, level: finale ? .29 : .085 }],
        f, dur: dur * (dur > .33 ? .96 : .79), gain: .235 * accent, a: soft ? .005 : .024,
        sustain: soft ? .29 : .62, decay: .17, release: soft ? .115 : .06, cutoff: 1750, sweep: 2.1,
        vib: dur > .36 ? [f * .003, 5.1] : undefined,
      });
      break;
    }
    case 'arp':
      note(env, t, { waves: [{ type:'sine' }, {type:'sine', octave:2, level:.16, detune:14}],
        f, dur: Math.min(.36,dur), gain: .137 * accent, a:.003, sustain:.15, decay:.085, release:.09, cutoff:4000 });
      break;
    case 'pad':
      note(env, t, {
        waves: [{type:'triangle',detune:-4},{type:'sine',detune:4,level:.6}],
        f, dur: dur * .9, gain: .056, a:.09, sustain:.62, decay:.5, release:.15, cutoff:1050,
      });
      break;
  }
}
