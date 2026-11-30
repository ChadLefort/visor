import { expect, it } from 'bun:test';

import { INTRO_MS, SCAN_MS } from '@visor/brand/intro';
import { currentColors } from '@visor/cli-shared/theme/colors';
import {
  halfBlocks,
  introPixels,
  markPixels,
  markSize,
  scanEye,
} from '@visor/cli-shared/theme/logo';

const { primary } = currentColors();
const accent = [1, 3, 5].map((at) => Number.parseInt(primary.slice(at, at + 2), 16));

it("shrinks the mascot to a round mark whose eye keeps the CLI's accent at every size", () => {
  for (const size of [4, 8, 16, 24, 32, 40]) {
    const pixels = markPixels(primary, size);
    const middle = Math.floor(size / 2);

    expect(pixels).toHaveLength(size);
    expect([pixels[0]?.[0], pixels[0]?.at(-1), pixels.at(-1)?.[0], pixels.at(-1)?.at(-1)]).toEqual([
      null,
      null,
      null,
      null,
    ]);
    expect(pixels[middle]?.[0]).not.toBeNull();
    expect(pixels.flat()).toContainEqual(accent);
  }
});

it('draws two rows of pixels to a line of half blocks', () => {
  const lines = halfBlocks([
    [[1, 2, 3], null, null],
    [[4, 5, 6], [7, 8, 9], null],
  ]);

  expect(lines).toEqual([
    [{ char: '▀', fg: '#010203', bg: '#040506' }, { char: '▄', fg: '#070809' }, { char: ' ' }],
  ]);
});

const eyeColumns = (pixels: (readonly number[] | null)[][]) => [
  ...new Set(
    pixels.flatMap((row) =>
      row.flatMap((pixel, x) => (String(pixel) === String(accent) ? [x] : [])),
    ),
  ),
];

it('moves only the eye, a whole pixel at a time', () => {
  const centre = markPixels(primary, 16);
  const left = markPixels(primary, 16, -2);
  const shell = (pixels: typeof centre) => pixels.map((row) => [row[0], row.at(-1)]);

  expect(Math.min(...eyeColumns(left))).toBe(Math.min(...eyeColumns(centre)) - 2);
  expect(shell(left)).toEqual(shell(centre));
});

it("scans like the app's loader: left, right, then back to centre", () => {
  const path = Array.from({ length: SCAN_MS / 100 }, (_, step) => scanEye(step * 100, 16));

  expect(path[0]).toBe(0);
  expect(Math.min(...path)).toBe(-3);
  expect(Math.max(...path)).toBe(3);
  expect(path.indexOf(-3)).toBeLessThan(path.indexOf(3));
  expect(path.at(-1)).toBe(0);
  expect(scanEye(SCAN_MS, 16)).toBe(0);
  expect(
    new Set(Array.from({ length: SCAN_MS / 100 }, (_, step) => scanEye(step * 100, 8))),
  ).toEqual(new Set([-1, 0, 1]));
});

it('shows the mark whole, lights the eye with a flicker, then looks around once', () => {
  const rows = (ms: number) =>
    introPixels(primary, ms, 16).filter((row) => row.some(Boolean)).length;

  const lit = (ms: number) => eyeColumns(introPixels(primary, ms, 16)).length > 0;
  const eye = (ms: number) => Math.min(...eyeColumns(introPixels(primary, ms, 16)));

  expect(rows(0)).toBe(rows(INTRO_MS));
  expect([50, 120, 190, 250, 300, 400].map(lit)).toEqual([false, true, false, true, false, true]);

  const centre = eye(400);
  const path = Array.from({ length: 20 }, (_, step) => eye(450 + step * 60));

  expect(Math.min(...path)).toBeLessThan(centre);
  expect(Math.max(...path)).toBeGreaterThan(centre);
  expect(path.indexOf(Math.min(...path))).toBeLessThan(path.indexOf(Math.max(...path)));
  expect(introPixels(primary, INTRO_MS, 16)).toEqual(markPixels(primary, 16));
});

it('draws the largest mark that fits with room around it, and falls back smaller', () => {
  expect(markSize(120, 40)).toBe(40);
  expect(markSize(80, 24)).toBe(40);
  expect(markSize(80, 23)).toBe(32);
  expect(markSize(30, 12)).toBe(16);
  expect(markSize(12, 6)).toBe(8);
});
