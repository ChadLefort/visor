import { expect, test } from 'bun:test';

import { FRAME_LIGHT_STEPS } from './frame';
import {
  bulbColor,
  dimmable,
  FRAME_LIGHT_CASES,
  lightSteps,
  shade,
  whitesFor,
} from './frame-lights';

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
