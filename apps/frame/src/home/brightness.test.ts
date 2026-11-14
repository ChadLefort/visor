import { expect, it } from 'bun:test';

import { FRAME_LIGHT_STEPS as DEFAULT_STEPS } from '@visor/shared/frame';

import { activeStep, dragLevel, tapLevel } from './brightness';

it('sets exactly a step tapped near its mark, else the level under the finger', () => {
  // A 300 px track: the 30 mark is at 90 px.
  expect(tapLevel(90, 300, DEFAULT_STEPS)).toBe(30);
  expect(tapLevel(110, 300, DEFAULT_STEPS)).toBe(30);
  expect(tapLevel(70, 300, DEFAULT_STEPS)).toBe(30);
  // 25 px off: the finger's own level.
  expect(tapLevel(115, 300, DEFAULT_STEPS)).toBe(38);
  // Past either end stays within 0 to 100, and the 100 mark takes the end.
  expect(tapLevel(-20, 300, DEFAULT_STEPS)).toBe(0);
  expect(tapLevel(320, 300, DEFAULT_STEPS)).toBe(100);
  expect(tapLevel(150, 300, [])).toBe(50);
});

it('snaps a drag to a step within 3, and nowhere else', () => {
  expect(dragLevel(28, DEFAULT_STEPS)).toBe(30);
  expect(dragLevel(33, DEFAULT_STEPS)).toBe(30);
  expect(dragLevel(34, DEFAULT_STEPS)).toBe(34);
  expect(dragLevel(62, DEFAULT_STEPS)).toBe(62);
  expect(dragLevel(98, DEFAULT_STEPS)).toBe(100);
});

it('names the step the light is at, within 2', () => {
  expect(activeStep(31, DEFAULT_STEPS)).toBe(30);
  expect(activeStep(33, DEFAULT_STEPS)).toBeUndefined();
  expect(activeStep(75, DEFAULT_STEPS)).toBe(75);
});
