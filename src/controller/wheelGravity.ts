type Vector = [number, number, number];

/**
 * A trick flick can be stronger than gravity. Subtract the phone's estimate
 * of hand acceleration when the result is physically plausible. If the OS
 * doesn't provide it, briefly hold the last reliable pose during an impulse.
 * The trick detector still sees the unmodified sample.
 */
export class WheelGravity {
  private heldMs = 0;
  private last: Vector | null = null;

  read(raw: Vector, linear: Vector | null, dtMs: number): Vector {
    let pose = raw;
    if (linear) {
      const x = raw[0] - linear[0], y = raw[1] - linear[1], z = raw[2] - linear[2];
      const error = Math.abs(Math.hypot(x, y, z) - 9.81);
      if (error < 1.1 && Math.hypot(...linear) > 0.35) pose = [x, y, z];
    }
    if (Math.abs(Math.hypot(...pose) - 9.81) > 3 && this.last) {
      this.heldMs += dtMs;
      if (this.heldMs <= 85) return this.last;
    } else {
      this.heldMs = 0;
      this.last = pose;
    }
    return pose;
  }
}
