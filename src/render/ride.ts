/** Exact response of an underdamped spring between impulses.
 * One long frame advances the spring as far as several short ones. */
export class Suspension {
  constructor(private stiffness = 260, private damping = 14) {}
  height = 0;
  velocity = 0;

  advance(dt: number): void {
    const a = this.damping * 0.5;
    const w = Math.sqrt(this.stiffness - a * a);
    const c = Math.cos(w * dt), s = Math.sin(w * dt) / w;
    const decay = Math.exp(-a * dt);
    const x = this.height, v = this.velocity;
    this.height = decay * (x * c + (v + a * x) * s);
    this.velocity = decay * (v * c - (this.stiffness * x + a * v) * s);
  }
}

/** Weight of the previous target when integrating a moving target across
 * the frame. A regular lerp treats it as stationary at its final position. */
export function previousWeight(step: number): number {
  if (step < 0.001) return step * (0.5 - step / 3);
  return -Math.expm1(-step) / step - Math.exp(-step);
}
