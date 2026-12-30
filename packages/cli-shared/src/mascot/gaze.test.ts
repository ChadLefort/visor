import { expect, test } from 'bun:test';

import { glancing } from './gaze';

const seconds = (from: number, to: number, step: number) =>
  Array.from({ length: Math.round((to - from) / step) }, (_, at) => from + at * step);

test('glances stay inside the eye and come back to few enough places to keep an image of each', () => {
  const gazes = seconds(0, 600, 0.08).map(glancing);
  const places = new Set(gazes.map(({ x, y }) => `${x} ${y}`));

  expect(gazes.every(({ x, y }) => Math.hypot(x, y) <= 1.1)).toBe(true);
  expect(places.size).toBeGreaterThan(8);
  expect(places.size).toBeLessThan(64);
});
