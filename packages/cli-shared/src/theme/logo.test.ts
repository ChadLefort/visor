import { expect, it } from 'bun:test';

import type { TerminalCapabilities } from '@opentui/core';
import { MASCOT_REACH, SCAN_MS } from '@visor/brand/intro';
import { MASCOT_SIZE } from '@visor/brand/mascot';
import { currentColors } from '@visor/cli-shared/theme/colors';
import {
  cellAspectRatio,
  halfBlocks,
  imageMarkSize,
  isDarkColor,
  markPixels,
  markSize,
  mascotImage,
  scanEye,
  scanMarkEye,
  supportsPixelLogo,
} from '@visor/cli-shared/theme/logo';

const { primary } = currentColors();
const accent = [1, 3, 5].map((at) => Number.parseInt(primary.slice(at, at + 2), 16));

it("shrinks the mascot to a round mark whose eye keeps the CLI's accent at every size", () => {
  for (const size of [4, 8, 16, 24]) {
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
  const markPath = Array.from({ length: SCAN_MS / 100 }, (_, step) => scanMarkEye(step * 100));

  expect(markPath[0]).toBe(0);
  expect(Math.min(...markPath)).toBe(-MASCOT_REACH);
  expect(Math.max(...markPath)).toBe(MASCOT_REACH);
  expect(markPath.indexOf(-MASCOT_REACH)).toBeLessThan(markPath.indexOf(MASCOT_REACH));
  expect(markPath.at(-1)).toBe(0);
  expect(scanMarkEye(SCAN_MS)).toBe(0);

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

it('caps the half-block mark near desktop scale and shrinks in small panes', () => {
  expect(markSize(120, 40)).toBe(24);
  expect(markSize(80, 24)).toBe(24);
  expect(markSize(32, 16)).toBe(24);
  expect(markSize(30, 12)).toBe(16);
  expect(markSize(12, 6)).toBe(8);
});

it('renders crisp 4x mascot RGBA with transparent corners, soft halo and shifting pupil', () => {
  const pixelAt = (
    bitmap: ReturnType<ReturnType<typeof mascotImage>['raw']>,
    x: number,
    y: number,
  ) => {
    const offset = (y * bitmap.width + x) * 4;

    return [
      bitmap.data[offset] ?? 0,
      bitmap.data[offset + 1] ?? 0,
      bitmap.data[offset + 2] ?? 0,
      bitmap.data[offset + 3] ?? 0,
    ];
  };

  const accentCols = (bitmap: ReturnType<ReturnType<typeof mascotImage>['raw']>) => {
    const cols = new Set<number>();

    for (let y = 0; y < bitmap.height; y++) {
      for (let x = 0; x < bitmap.width; x++) {
        const px = pixelAt(bitmap, x, y);

        if (px[3] === 255 && px[0] === accent[0] && px[1] === accent[1] && px[2] === accent[2]) {
          cols.add(x);
        }
      }
    }

    return cols;
  };

  const centre = mascotImage(primary, 0, true).raw('rgba8');
  const left = mascotImage(primary, -2, true).raw('rgba8');

  expect(centre.width).toBe(MASCOT_SIZE * 4);
  expect(centre.height).toBe(MASCOT_SIZE * 4);
  expect(centre.data[3]).toBe(0);

  const darkHalo = pixelAt(centre, 32 * 4, 4 * 4);
  const centreLeftEdge = Math.min(...accentCols(centre));
  const shiftedLeftEdge = Math.min(...accentCols(left));

  expect(shiftedLeftEdge).toBe(centreLeftEdge - 8);

  const light = mascotImage(primary, 0, false).raw('rgba8');
  const lightHalo = pixelAt(light, 32 * 4, 4 * 4);

  expect(darkHalo.slice(0, 3)).toEqual(accent);
  expect(darkHalo[3]).toBeGreaterThan(lightHalo[3] ?? 0);
  expect(lightHalo[3]).toBeGreaterThan(0);
});

it('sizes pixel graphics near the desktop launch mark and detects graphics protocols', () => {
  expect(imageMarkSize(120, 40, 2)).toEqual({ width: 16, height: 8 });
  expect(imageMarkSize(120, 40, 2.2)).toEqual({ width: 16, height: 7 });
  expect(imageMarkSize(14, 10, 2)).toEqual({ width: 10, height: 5 });
  expect(imageMarkSize(40, 6, 2)).toEqual({ width: 8, height: 4 });

  expect(cellAspectRatio({ width: 1200, height: 800 }, 120, 40)).toBe(2);
  expect(cellAspectRatio(null, 120, 40)).toBe(2);

  const baseCaps = {
    kitty_graphics: false,
    sixel: false,
    multiplexer: 'none',
    terminal: { name: 'ghostty', version: '1.0', from_xtversion: true },
  } as TerminalCapabilities;

  expect(supportsPixelLogo(null, false)).toBe(false);
  expect(supportsPixelLogo(baseCaps, true)).toBe(false);
  expect(supportsPixelLogo({ ...baseCaps, kitty_graphics: true }, false)).toBe(true);
  expect(supportsPixelLogo({ ...baseCaps, kitty_graphics: true, multiplexer: 'tmux' }, true)).toBe(
    false,
  );
  expect(supportsPixelLogo({ ...baseCaps, sixel: true }, true)).toBe(true);
  expect(supportsPixelLogo({ ...baseCaps, sixel: true }, false)).toBe(false);
});

it('reuses cached NativeImage frames for the same theme and classifies dark vs light panels', () => {
  expect(isDarkColor('#282c34')).toBe(true);
  expect(isDarkColor('#f6f8fa')).toBe(false);

  const first = mascotImage(primary, 0, true);
  const second = mascotImage(primary, 0, true);

  expect(second).toBe(first);
  expect(first.width).toBe(MASCOT_SIZE * 4);
});
