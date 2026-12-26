import { expect, test } from 'bun:test';

import { SCAN_MS } from '@visor/brand/intro';

import { glancing, scanning } from './gaze';

const seconds = (from: number, to: number, step: number) =>
  Array.from({ length: Math.round((to - from) / step) }, (_, at) => from + at * step);

test('a loader looks left, then right, then ahead, over and over', () => {
  const across = seconds(0, SCAN_MS / 1000, 0.1).map((t) => scanning(t + 0.05).x);

  expect(across[0]).toBe(0);
  expect(Math.min(...across)).toBe(-1);
  expect(Math.max(...across)).toBe(1);
  expect(across.indexOf(-1)).toBeLessThan(across.indexOf(1));
  expect(across.at(-1)).toBe(0);
  expect(scanning(SCAN_MS / 1000 + 0.05)).toEqual(scanning(0.05));
});

test('glances stay inside the eye and come back to few enough places to keep an image of each', () => {
  const gazes = seconds(0, 600, 0.08).map(glancing);
  const places = new Set(gazes.map(({ x, y }) => `${x} ${y}`));

  expect(gazes.every(({ x, y }) => Math.hypot(x, y) <= 1.1)).toBe(true);
  expect(places.size).toBeGreaterThan(8);
  expect(places.size).toBeLessThan(64);
});
