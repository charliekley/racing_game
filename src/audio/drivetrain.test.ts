import { expect, it } from 'vitest';
import { Drivetrain } from './drivetrain';
import type { KartAudioState } from './mapping';

const state: KartAudioState = {
  slot: 0, human: true, speed: 10.9, boosting: false, grounded: true, drift: 0, silent: false, rolling: false, pan: 0,
};

it('drops pitch on upshift and holds the gear near its threshold', () => {
  const motor = new Drivetrain();
  const low = motor.sample(state, 0);
  const high = motor.sample({ ...state, speed: 11.1 }, 0.04);
  expect(high.pitch).toBeLessThan(low.pitch);
  motor.sample(state, 0.08);
  expect(motor.gear).toBe(1);
  motor.sample({ ...state, speed: 8 }, 0.12);
  expect(motor.gear).toBe(0);
});

it('distinguishes grass from a slide and cuts tyre sound in the air or during rescue', () => {
  const motor = new Drivetrain();
  const slide = { ...state, drift: 2 };
  const grass = motor.sample({ ...slide, offroad: true }, 0);
  expect(grass.tyreHz).toBeLessThan(motor.sample(slide, 0.1).tyreHz);
  expect(motor.sample({ ...slide, grounded: false }, 0.2).tyreLevel).toBe(0);
  const silent = motor.sample({ ...slide, silent: true }, 0.3);
  expect([silent.level, silent.tyreLevel]).toEqual([0, 0]);
});
