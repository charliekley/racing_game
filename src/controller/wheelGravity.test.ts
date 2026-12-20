import { expect, it } from 'vitest';
import { WheelGravity } from './wheelGravity';
import { DEFAULT_STEERING, SteeringProcessor } from './steering';

it('separates a lateral trick from wheel roll in both grips', () => {
  for (const sign of [1, -1]) {
    const gravity = new WheelGravity();
    const wheel = new SteeringProcessor();
    for (let i = 0; i < 20; i++) {
      const g = gravity.read([sign * 9.81, 15, 0], [0, 15, 0], 16);
      expect(wheel.update(g[0], g[1], 0, 16).steer).toBe(0);
    }
  }
});

it('rejects a short impulse without a linear sensor and releases a sustained one', () => {
  const gravity = new WheelGravity();
  gravity.read([9.8, 0, 0], null, 16);
  expect(gravity.read([9.8, 16, 0], null, 35)[1]).toBe(0);
  expect(gravity.read([9.8, 16, 0], null, 65)[1]).toBe(16);
});

it('keeps the dead zone while responding quickly to full lock', () => {
  const wheel = new SteeringProcessor(DEFAULT_STEERING);
  wheel.update(9.8, 0, 0, 16);
  expect(wheel.update(9.8, 0.3, 0, 16).steer).toBe(0);
  expect(wheel.update(6, 7, 0, 20).steer).toBeGreaterThan(0.6);
});
