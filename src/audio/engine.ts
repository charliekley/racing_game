/**
 * AudioEngine: owns the one AudioContext and wires everything together.
 *
 *   engine voices ------> engineBus --\
 *   player/race one-shots -> sfxBus ---+--> fx compressor --\
 *   bots' one-shots ------> otherBus --/                    +--> master --> limiter --> speakers
 *   music ---------------------------------> musicBus -----/
 *
 * PRIORITIES (the "sounds cut out with 12 racers" fix, see mixer.ts): the music has its own path, so the effects'
 * compressor (which squeezes busy moments) never pulls the music down; the final limiter only catches real peaks
 * (high threshold), so it does not pump either. One-shots go through a priority mixer: race and player sounds
 * first, bots' sounds on a small budget, quieter, rate-limited and the first to be dropped.
 *
 * Browsers refuse to make sound until the user has interacted with the page,
 * so the AudioContext is created on the first key press / click / gamepad
 * button. Until then (and if Web Audio is missing) every method does nothing.
 */
import { botEngineGain, countdownCue, engineParams, planVoices, soundsForEvent, type Cue, type KartAudioState, type MapContext, type SoundId, type VoiceKind } from './mapping';
import { OneShotPlayer } from './mixer';
import { KartVoice, LiteVoice, PackRumble, type EngineVoice } from './kartVoice';
import { SampleBank } from './samples';
import { notesBetween, stepSeconds, swingOffset, type Song } from './sequencer';
import { SONGS, type MusicId } from './songs';
import { musicNote, type SynthEnv } from './synth';
import type { WorldEvent } from '../sim/world';

const MUTE_KEY = 'tiltkart.muted';
const MUSIC_VOL_KEY = 'tiltkart.musicVol';
/** Default bus levels (`other` = bots' one-shots, on top of their own lower gains). */
const LEVELS = { engine: 0.26, sfx: 0.85, other: 0.6, music: 0.62 };
/** Engine voices are updated this often (s), not every frame: 30 Hz is plenty for smooth pitch glides. */
const VOICE_UPDATE_PERIOD = 1 / 30;
/** Bot voice assignment (who is nearest to a human) is re-evaluated this often (s). */
const VOICE_PLAN_PERIOD = 0.3;
/** Music tempo multiplier on the final lap. */
export const FINAL_LAP_TEMPO = 1.15;

function readStore(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function writeStore(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* storage can be blocked */
  }
}

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private failed = false;
  private master!: GainNode;
  private engineBus!: GainNode;
  private sfxBus!: GainNode;
  private otherBus!: GainNode;
  private shots: OneShotPlayer | null = null;
  /** Each bot's distance (m) to the nearest human, from the last update() (for the one-shot priorities). */
  private dists = new Map<number, number>();
  private musicBus!: GainNode;
  private analyser!: AnalyserNode;
  private noise!: AudioBuffer;
  private samples: SampleBank | null = null;
  private voices = new Map<number, EngineVoice>();
  private kinds = new Map<number, VoiceKind>();
  private pack: PackRumble | null = null;
  private sinceVoiceUpdate = 1;
  private sinceVoicePlan = 1;
  private musicIn!: GainNode;
  private delay!: DelayNode;
  private rollTimers = new Map<number, number>();
  private muteIcon: HTMLElement | null = null;

  muted = readStore(MUTE_KEY) === '1';
  musicVolume = (() => {
    const v = parseFloat(readStore(MUSIC_VOL_KEY) ?? '');
    return Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 1;
  })();

  // Music sequencer state.
  private musicId: MusicId | null = null;
  private song: Song | null = null;
  private songGain: GainNode | null = null;
  private nextStep = 0;
  private nextStepTime = 0;
  private tempoMul = 1;
  private scheduler: ReturnType<typeof setInterval> | null = null;
  private wantedMusic: MusicId | null = null;

  /** Counters for debugging/verification (read through `window.__game.audio.stats`). */
  readonly stats = { oneShots: 0, skipped: 0, musicNotes: 0, kartVoices: 0, liteVoices: 0, packKarts: 0, engineNodes: 0, oneShotsLive: 0, botShotsLive: 0 };

  constructor() {
    this.updateMuteIcon();
    const unlock = () => this.unlock();
    for (const type of ['keydown', 'pointerdown', 'touchstart'] as const) {
      window.addEventListener(type, unlock, { passive: true });
    }
    // Gamepad buttons fire no events: poll until the audio is unlocked.
    const poll = setInterval(() => {
      if (this.ctx) return clearInterval(poll);
      const pads = navigator.getGamepads?.() ?? [];
      if (pads.some((p) => p?.buttons.some((b) => b.pressed))) this.unlock();
    }, 250);
    window.addEventListener('keydown', (e) => {
      if (e.repeat || (e.target instanceof HTMLInputElement)) return;
      if (e.code === 'KeyM') this.toggleMute();
      if (e.code === 'BracketLeft') this.setMusicVolume(this.musicVolume - 0.2);
      if (e.code === 'BracketRight') this.setMusicVolume(this.musicVolume + 0.2);
    });
  }

  /** True while the game is paused: the whole sound engine is frozen and continues exactly where it stopped. */
  private paused = false;
  setPaused(on: boolean): void {
    this.paused = on;
    if (!this.ctx) return;
    void (on ? this.ctx.suspend() : this.ctx.resume()).catch(() => undefined);
  }

  // --- Setup -------------------------------------------------------------------

  /** Create (or resume) the AudioContext. Safe to call any time, any number of times. */
  unlock(): void {
    if (this.failed) return;
    try {
      if (!this.ctx) this.build();
      if (this.ctx && !this.paused && this.ctx.state !== 'running') void this.ctx.resume().catch(() => undefined);
    } catch {
      this.failed = true; // no Web Audio: stay silent
      return;
    }
    if (this.wantedMusic && !this.musicId) this.playMusic(this.wantedMusic);
  }

  private build(): void {
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) throw new Error('no Web Audio');
    const ctx = new Ctor({ latencyHint: 'interactive' });
    this.ctx = ctx;

    // Master chain: gain (mute) -> limiter -> out. The limiter only catches real peaks (threshold -3 dB), so the
    // music is not pumped by every crash; the effects are evened out BEFORE they meet the music (fxComp below).
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -3;
    limiter.knee.value = 0;
    limiter.ratio.value = 20;
    limiter.attack.value = 0.002;
    limiter.release.value = 0.15;
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.9;
    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 512;
    this.master.connect(limiter).connect(ctx.destination);
    limiter.connect(this.analyser);

    // Effects compressor (engines + one-shots only, never the music): keeps 12 karts' worth of sound from clipping.
    const fxComp = ctx.createDynamicsCompressor();
    fxComp.threshold.value = -14;
    fxComp.knee.value = 10;
    fxComp.ratio.value = 6;
    fxComp.attack.value = 0.004;
    fxComp.release.value = 0.25;
    fxComp.connect(this.master);

    const bus = (level: number, to: AudioNode) => {
      const g = ctx.createGain();
      g.gain.value = level;
      g.connect(to);
      return g;
    };
    this.engineBus = bus(LEVELS.engine, fxComp);
    this.sfxBus = bus(LEVELS.sfx, fxComp);
    this.otherBus = bus(LEVELS.other, fxComp);
    this.musicBus = bus(LEVELS.music * this.musicVolume, this.master);
    this.buildMusicFx(ctx);

    // Two seconds of white noise, shared by every noise source.
    this.noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;

    this.samples = new SampleBank(ctx);
    this.shots = new OneShotPlayer(ctx, this.sfxBus, this.otherBus, this.noise, (id) => this.samples?.get(id) ?? null);
  }

  /**
   * Music effects (built once): the song plays into `musicIn`, which feeds
   *   - the dry signal straight to the music bus,
   *   - an echo ("delay": a copy repeated a bit later, each repeat quieter and duller), and
   *   - a reverb (a ConvolverNode: it "convolves" the sound with an impulse response, here a burst of noise
   *     that fades away, which sounds like a small room).
   * Only a handful of nodes in total, no matter how many notes play.
   */
  private buildMusicFx(ctx: AudioContext): void {
    this.musicIn = ctx.createGain();
    this.musicIn.connect(this.musicBus);

    this.delay = ctx.createDelay(1);
    this.delay.delayTime.value = 0.3;
    const feedback = ctx.createGain();
    feedback.gain.value = 0.21;
    const tone = ctx.createBiquadFilter();
    tone.type = 'lowpass';
    tone.frequency.value = 2400;
    const delayWet = ctx.createGain();
    delayWet.gain.value = 0.105;
    this.musicIn.connect(this.delay);
    this.delay.connect(tone).connect(feedback).connect(this.delay); // the repeats
    tone.connect(delayWet).connect(this.musicBus);

    // Impulse response: 1.3 s of noise that decays away.
    const len = Math.floor(ctx.sampleRate * 1.3);
    const ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = ir.getChannelData(c);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
    }
    const verb = ctx.createConvolver();
    verb.buffer = ir;
    const verbWet = ctx.createGain();
    verbWet.gain.value = 0.14;
    this.musicIn.connect(verb).connect(verbWet).connect(this.musicBus);
  }

  /** Is the context up and running (after a user gesture)? */
  get running(): boolean {
    return this.ctx?.state === 'running';
  }

  private env(out: AudioNode): SynthEnv {
    return { ctx: this.ctx!, out, noise: this.noise };
  }

  // --- One-shot effects --------------------------------------------------------

  /** Play a cue now (or after `delay` seconds), if the priorities allow it (mixer.ts). */
  playCue(cue: Cue, delay = 0): void {
    const ctx = this.ctx;
    if (!ctx || !this.shots || this.muted || cue.gain <= 0.01) return;
    const dist = cue.prio === 'other' && cue.slot !== undefined ? this.dists.get(cue.slot) : undefined;
    if (this.shots.play(cue, ctx.currentTime + 0.01 + delay, dist)) this.stats.oneShots++;
    else this.stats.skipped++;
  }

  /** A race / UI sound ('top' priority, unless `prio` says otherwise). */
  play(id: SoundId, gain = 1, rate = 1, prio: Cue['prio'] = 'top'): void {
    this.playCue({ id, gain, rate, prio });
  }

  /** Feed sim events (from Game.handleEvents). */
  handleEvents(events: WorldEvent[], ctx: MapContext): void {
    if (!this.ctx) return;
    for (const e of events) {
      for (const cue of soundsForEvent(e, ctx)) this.playCue(cue);
    }
  }

  /** Countdown beep for 3, 2 or 1 (GO comes from the 'go' event). */
  countdown(n: number): void {
    this.playCue(countdownCue(n));
  }

  /** The results fanfare, then the calm results loop. */
  results(): void {
    this.play('resultsJingle');
    this.playMusic('results');
  }

  // --- Per-frame loops (engines, drift squeal, item roulette) -------------------

  /**
   * Called every frame with every kart's state. Roulette ticks run every frame; engine voices are
   * (re)planned a few times per second and their parameters written at ~30 Hz (see kartVoice.ts for why).
   */
  update(dt: number, karts: KartAudioState[]): void {
    if (!this.ctx || !this.running) return;
    for (const k of karts) {
      if (!k.human && k.dist !== undefined) this.dists.set(k.slot, k.dist);
      // Roulette: tick faster as it rolls. Only for people, bots are silent about it.
      if (k.rolling && k.human) {
        const left = (this.rollTimers.get(k.slot) ?? 0) - dt;
        if (left <= 0) {
          this.play('rouletteTick', 1, 0.9 + Math.random() * 0.25, 'player');
          this.rollTimers.set(k.slot, 0.075);
        } else this.rollTimers.set(k.slot, left);
      } else this.rollTimers.delete(k.slot);
    }

    this.sinceVoicePlan += dt;
    this.sinceVoiceUpdate += dt;
    if (this.sinceVoicePlan >= VOICE_PLAN_PERIOD || karts.length !== this.kinds.size) {
      this.sinceVoicePlan = 0;
      this.applyPlan(planVoices(karts, this.kinds));
    }
    if (this.sinceVoiceUpdate < VOICE_UPDATE_PERIOD) return;
    this.sinceVoiceUpdate = 0;

    let packCount = 0;
    let packRev = 0;
    for (const k of karts) {
      if (this.kinds.get(k.slot) === 'pack') {
        packCount++;
        packRev += engineParams(k).gain; // 0.35..0.85: a stand-in for how hard they rev
        continue;
      }
      this.voices.get(k.slot)?.update(k, k.human ? 1 : botEngineGain(k.dist));
    }
    this.pack?.update(packCount, packCount ? Math.max(0, Math.min(1, (packRev / packCount - 0.35) / 0.5)) : 0);
    this.stats.packKarts = packCount;
    if (this.shots) {
      const live = this.shots.mixer.live(this.ctx.currentTime);
      this.stats.oneShotsLive = live.shots;
      this.stats.botShotsLive = live.other;
    }
  }

  /** Create / dispose voices so each kart has the kind the plan says. */
  private applyPlan(plan: Map<number, VoiceKind>): void {
    const ctx = this.ctx!;
    if (!this.pack) this.pack = new PackRumble(ctx, this.engineBus, this.noise);
    for (const [slot, v] of this.voices) {
      const kind = plan.get(slot);
      if (kind === undefined || kind === 'pack' || kind !== this.kinds.get(slot)) {
        v.dispose();
        this.voices.delete(slot);
      }
    }
    for (const [slot, kind] of plan) {
      if (kind === 'pack' || this.voices.has(slot)) continue;
      this.voices.set(slot, kind === 'full' ? new KartVoice(ctx, this.engineBus, this.noise) : new LiteVoice(ctx, this.engineBus));
    }
    this.kinds = plan;
    this.countVoices();
  }

  private countVoices(): void {
    let full = 0;
    let lite = 0;
    let nodes = this.pack?.nodeCount ?? 0;
    for (const [slot, v] of this.voices) {
      if (this.kinds.get(slot) === 'full') full++;
      else lite++;
      nodes += v.nodeCount;
    }
    this.stats.kartVoices = full;
    this.stats.liteVoices = lite;
    this.stats.engineNodes = nodes;
  }

  /** Silence all kart loops (e.g. when leaving the race). */
  stopKarts(): void {
    for (const v of this.voices.values()) v.dispose();
    this.voices.clear();
    this.kinds.clear();
    this.pack?.dispose();
    this.pack = null;
    this.rollTimers.clear();
    this.dists.clear();
    this.stats.kartVoices = 0;
    this.stats.liteVoices = 0;
    this.stats.packKarts = 0;
    this.stats.engineNodes = 0;
  }

  // --- Music -------------------------------------------------------------------

  /** Start a tune (restarts if it is already playing a different one). Null stops the music. */
  playMusic(id: MusicId | null): void {
    this.wantedMusic = id; // remembered in case the context is not unlocked yet
    if (!this.ctx) return;
    if (id === this.musicId) return;
    this.fadeOutSong();
    this.musicId = id;
    if (!id) return this.stopScheduler();
    this.song = SONGS[id];
    this.tempoMul = 1;
    this.nextStep = 0;
    this.nextStepTime = this.ctx.currentTime + 0.08;
    this.songGain = this.ctx.createGain();
    this.songGain.connect(this.musicIn);
    this.setDelayTime();
    if (!this.scheduler) this.scheduler = setInterval(() => this.schedule(), 40);
  }

  /** Speed the music up (final lap) or back to normal. Takes effect from the next step. */
  setFinalLap(on: boolean): void {
    this.tempoMul = on ? FINAL_LAP_TEMPO : 1;
    this.setDelayTime();
  }

  /** Echo time = a dotted eighth note (3 sixteenth steps) of the current song and tempo, so repeats fall in rhythm. */
  private setDelayTime(): void {
    if (!this.ctx || !this.song) return;
    this.delay.delayTime.setTargetAtTime(Math.min(0.9, stepSeconds(this.song, this.tempoMul) * 3), this.ctx.currentTime, 0.05);
  }

  private fadeOutSong(): void {
    const g = this.songGain;
    if (!g || !this.ctx) return;
    g.gain.setTargetAtTime(0, this.ctx.currentTime, 0.12);
    setTimeout(() => g.disconnect(), 800);
    this.songGain = null;
  }

  private stopScheduler(): void {
    if (this.scheduler) clearInterval(this.scheduler);
    this.scheduler = null;
    this.song = null;
  }

  /**
   * Called every 40 ms: queue the notes of every step that falls in the next ~0.32 s. The look-ahead is longer
   * than the timer needs so that a slow frame on the main thread (a busy 12-kart race) does not leave a gap in the
   * music: the audio thread already has the next notes.
   */
  private schedule(): void {
    const ctx = this.ctx;
    const song = this.song;
    if (!ctx || !song || !this.songGain || ctx.state !== 'running') return;
    // After a throttled background tab, do not play a burst of missed notes.
    if (this.nextStepTime < ctx.currentTime - 0.3) this.nextStepTime = ctx.currentTime + 0.05;
    const env = this.env(this.songGain);
    const horizon = ctx.currentTime + 0.32;
    while (this.nextStepTime < horizon) {
      const sec = stepSeconds(song, this.tempoMul);
      const t = this.nextStepTime + swingOffset(song, this.nextStep, sec);
      if (!this.muted) {
        for (const n of notesBetween(song, this.nextStep, this.nextStep + 1)) {
          musicNote(env, t, n.voice, n.midi, n.dur * sec, song, n.step, this.tempoMul > 1);
          this.stats.musicNotes++;
        }
      }
      this.nextStep++;
      this.nextStepTime += sec;
    }
  }

  // --- Mixer controls ------------------------------------------------------------

  toggleMute(): void {
    this.muted = !this.muted;
    writeStore(MUTE_KEY, this.muted ? '1' : '0');
    if (this.ctx) this.master.gain.setTargetAtTime(this.muted ? 0 : 0.9, this.ctx.currentTime, 0.03);
    this.updateMuteIcon();
    // Let the page (the lobby's sound chip) know.
    if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('tiltkart:mute', { detail: this.muted }));
  }

  setMusicVolume(v: number): void {
    this.musicVolume = Math.max(0, Math.min(1, Math.round(v * 10) / 10));
    writeStore(MUSIC_VOL_KEY, String(this.musicVolume));
    if (this.ctx) this.musicBus.gain.setTargetAtTime(LEVELS.music * this.musicVolume, this.ctx.currentTime, 0.05);
  }

  /** A tiny speaker icon in the corner, shown only while muted. */
  private updateMuteIcon(): void {
    if (this.muted && !this.muteIcon) {
      const el = document.createElement('div');
      el.textContent = '\u{1F507}';
      el.style.cssText = 'position:fixed;right:10px;bottom:8px;z-index:50;font-size:18px;opacity:.7;pointer-events:none';
      document.body.appendChild(el);
      this.muteIcon = el;
    }
    if (this.muteIcon) this.muteIcon.style.display = this.muted ? 'block' : 'none';
  }

  /** Current output loudness 0..1 (RMS of the final mix). For verifying that sound is being produced. */
  getLevel(): number {
    if (!this.ctx) return 0;
    const buf = new Float32Array(this.analyser.fftSize);
    this.analyser.getFloatTimeDomainData(buf);
    let sum = 0;
    for (const v of buf) sum += v * v;
    return Math.sqrt(sum / buf.length);
  }

  /** Debug summary for the browser console. */
  get debug(): Record<string, unknown> {
    return {
      state: this.ctx?.state ?? 'none',
      muted: this.muted,
      music: this.musicId,
      tempoMul: this.tempoMul,
      level: this.getLevel(),
      ...this.stats,
    };
  }
}
