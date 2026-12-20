import { engineParams, squealParams, type KartAudioState } from './mapping';

const UPSHIFT = [11, 19, 25];
const RATIO = [1.66, 1.33, 1.12, 0.97];

/** Sound only. Each driver's motor has its own shift history. Separate
 * up/down thresholds prevent gear hunting on long bends and boost exits. */
export class Drivetrain {
  gear = 0;
  private previousSpeed = 0;
  private lastTime = -1;
  private shiftAt = -1;
  private load = 0;

  sample(k: KartAudioState, now: number) {
    const speed = Math.abs(k.speed);
    const dt = now - this.lastTime;
    const reset = this.lastTime < 0 || dt > 0.4 || k.silent;
    if (reset) {
      this.gear = 0;
      this.load = 0;
      this.shiftAt = -1;
    }
    if (k.grounded && !k.silent) {
      const before = this.gear;
      while (this.gear < UPSHIFT.length && speed >= UPSHIFT[this.gear]) this.gear++;
      while (this.gear && speed < UPSHIFT[this.gear - 1] - 2.5) this.gear--;
      if (!reset && this.gear > before) this.shiftAt = now;
    }
    if (!reset && dt > 0) {
      const load = Math.max(-1, Math.min(1, (speed - this.previousSpeed) / (dt * 9)));
      this.load += (load - this.load) * (1 - Math.exp(-dt / 0.1));
    }
    this.lastTime = now;
    this.previousSpeed = speed;

    const e = engineParams(k);
    const cut = Math.max(0, 1 - (now - this.shiftAt) / 0.14);
    const rev = Math.min(1.1, speed / 28);
    const dirt = !!k.offroad && k.grounded;
    const scrub = Math.min(1, Math.abs(k.turn ?? 0) * rev / 1.6);
    const tyre = squealParams(k.drift, k.speed);
    // Reuse the squeal band for rolling noise on straights and gravel on grass.
    const freq = dirt ? 310 + 290 * rev : k.drift ? tyre.freq * (0.94 + 0.12 * scrub) : 760 + 530 * rev;
    const gain = dirt ? 0.52 * rev : k.drift ? tyre.gain * (0.64 + 0.24 * scrub) : rev * (0.046 + 0.14 * scrub);
    return {
      pitch: (62 + Math.min(138, speed * 4.75 * RATIO[this.gear])) *
        (k.boosting ? 1.16 : 1) * (k.grounded ? 1 : 1.09) * (1 + k.slot * 0.003),
      level: e.gain * (1 - 0.28 * cut + 0.09 * this.load),
      cutoff: e.cutoff * (0.91 + 0.24 * this.load - 0.24 * cut),
      hiss: e.noise * (k.boosting ? 0.78 : 0.38),
      tyreHz: freq,
      tyreQ: dirt ? 0.85 : k.drift ? 7 : 1.6,
      tyreLevel: k.silent || !k.grounded ? 0 : gain,
    };
  }
}
