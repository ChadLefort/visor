import { expect, it } from 'bun:test';

import { MASCOT_REACH } from '../intro';
import { MASCOT_PARTS, runs } from '../mascot';
import { blinkFrames, LENS_ROWS, LENS_TOP, scanSteps, WIDE_PUPIL } from './mascot-life';

it('closes the lid over the whole lens and opens it again', () => {
  const lids = blinkFrames().map(({ lid }) => lid);
  const shut = lids.indexOf(LENS_ROWS);

  expect(shut).toBeGreaterThan(0);
  expect(lids.at(-1)).toBe(0);
  expect(lids.slice(0, shut + 1)).toEqual(lids.slice(0, shut + 1).toSorted((a, b) => a - b));
  expect(lids.slice(shut)).toEqual(lids.slice(shut).toSorted((a, b) => b - a));

  const rows = runs(MASCOT_PARTS.lens).map(([, y]) => y);

  expect(Math.min(...rows)).toBe(LENS_TOP);
  expect(Math.max(...rows)).toBe(LENS_TOP + LENS_ROWS - 1);
});

it('scans from one side to the other a pixel at a time, as far as the eye reaches', () => {
  const xs = scanSteps().map(({ x }) => x);

  expect(Math.min(...xs)).toBe(-MASCOT_REACH);
  expect(Math.max(...xs)).toBe(MASCOT_REACH);
  xs.forEach((x, step) => expect(Math.abs(x - (xs.at(step - 1) ?? 0))).toBe(1));
});

it('widens the pupil around its bright middle without covering the glint', () => {
  const glint = new Set(MASCOT_PARTS.glint.flatMap(({ d }) => runs(d)).map(String));
  const wide = runs(WIDE_PUPIL);

  const bright = MASCOT_PARTS.pupil
    .filter(({ tone }) => tone === 'glow')
    .flatMap(({ d }) => runs(d));

  expect(wide.length).toBeGreaterThan(bright.length);
  expect(wide.some((cell) => glint.has(String(cell)))).toBe(false);
});
