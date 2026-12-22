import { expect, test } from 'bun:test';

import { FRAME_LIGHT_STEPS } from '../wire/frame';
import {
  activeStep,
  bulbColor,
  dimmable,
  dragLevel,
  FRAME_LIGHT_CASES,
  FRAME_LIGHT_STEP_CASES,
  lightSteps,
  shade,
  tapLevel,
  whitesFor,
} from './lights';

test('tells whether a light dims and what color it gives off', () => {
  for (const { name, light, ...expected } of FRAME_LIGHT_CASES) {
    const entity = { kind: 'light' as const, ...light };

    expect({ name, dimmable: dimmable(entity), color: bulbColor(entity) }).toEqual({
      name,
      ...expected,
    });
  }
});

test('shades a bulb color for text on it', () => {
  expect(shade('#ffd9a8', 0.25)).toBe('#40362a');
});

test("offers the whites inside a light's range", () => {
  expect(whitesFor({ minColorTemp: 2500, maxColorTemp: 4500 }).map(({ kelvin }) => kelvin)).toEqual(
    [2700, 4000],
  );

  expect(whitesFor({})).toEqual([]);
});

test("steps a light by the card's own steps, else the default", () => {
  expect(lightSteps({ steps: [5, 20, 40, 60, 90] })).toEqual([5, 20, 40, 60, 90]);
  expect(lightSteps({})).toBe(FRAME_LIGHT_STEPS);
});

test('lands a tap on a step near its mark, else the level under the finger', () => {
  for (const { at, length, steps = FRAME_LIGHT_STEPS, shows } of FRAME_LIGHT_STEP_CASES.tap) {
    expect({ at, length, level: tapLevel(at, length, steps) }).toEqual({
      at,
      length,
      level: shows,
    });
  }
});

test('snaps a drag to the nearest step within reach, and nowhere else', () => {
  for (const { level, steps = FRAME_LIGHT_STEPS, shows } of FRAME_LIGHT_STEP_CASES.drag) {
    expect({ level, snapped: dragLevel(level, steps) }).toEqual({ level, snapped: shows });
  }
});

test('names the step the light is at', () => {
  for (const { level, shows } of FRAME_LIGHT_STEP_CASES.lit) {
    expect({ level, step: activeStep(level, FRAME_LIGHT_STEPS) }).toEqual({ level, step: shows });
  }
});
