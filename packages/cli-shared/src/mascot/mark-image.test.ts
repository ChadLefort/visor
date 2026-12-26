import { expect, it } from 'bun:test';

import { MASCOT_REACH, SCAN_MS } from '@visor/brand/intro';
import { MASCOT_SIZE } from '@visor/brand/mascot-mark';
import { currentColors } from '@visor/cli-shared/theme/colors';

import { cellAspectRatio, imageMarkSize, mascotImage, scanMarkEye } from './mark-image';

const { primary } = currentColors();
const accent = [1, 3, 5].map((at) => Number.parseInt(primary.slice(at, at + 2), 16));

it("scans like the app's loader: left, right, then back to centre", () => {
  const path = Array.from({ length: SCAN_MS / 100 }, (_, step) => scanMarkEye(step * 100));

  expect(path[0]).toBe(0);
  expect(Math.min(...path)).toBe(-MASCOT_REACH);
  expect(Math.max(...path)).toBe(MASCOT_REACH);
  expect(path.indexOf(-MASCOT_REACH)).toBeLessThan(path.indexOf(MASCOT_REACH));
  expect(path.at(-1)).toBe(0);
});

it('draws the mark with clear corners, a soft glow and an eye that moves', () => {
  const pixelAt = ({ data, width }: ReturnType<typeof raw>, x: number, y: number) =>
    Array.from(data.slice((y * width + x) * 4, (y * width + x) * 4 + 4));

  const raw = (eye: number, dark: boolean) => mascotImage(primary, eye, dark).raw('rgba8');

  const middleRow = (bitmap: ReturnType<typeof raw>) =>
    Array.from({ length: 24 * 4 }, (_, x) => pixelAt(bitmap, x + 20 * 4, 32 * 4).join());

  const centre = raw(0, true);
  const left = raw(-2, true);
  const darkGlow = pixelAt(centre, 32 * 4, 2 * 4);

  expect([centre.width, centre.height]).toEqual([MASCOT_SIZE * 4, MASCOT_SIZE * 4]);
  expect(centre.data[3]).toBe(0);
  expect(middleRow(left).slice(12, 60)).toEqual(middleRow(centre).slice(20, 68));
  expect(darkGlow.slice(0, 3)).toEqual(accent);

  const lightGlow = pixelAt(raw(0, false), 32 * 4, 2 * 4);

  expect(darkGlow[3]).toBeGreaterThan(lightGlow[3] ?? 0);
  expect(lightGlow[3]).toBeGreaterThan(0);
});

it("sizes the mark by the terminal's real cells", () => {
  expect(imageMarkSize(120, 40, 2)).toEqual({ width: 16, height: 8 });
  expect(imageMarkSize(120, 40, 2.2)).toEqual({ width: 16, height: 7 });
  expect(imageMarkSize(14, 10, 2)).toEqual({ width: 10, height: 5 });
  expect(imageMarkSize(40, 8, cellAspectRatio({ width: 2888, height: 2058 }, 152, 49))).toEqual({
    width: 13,
    height: 6,
  });
  expect(cellAspectRatio(null, 120, 40)).toBe(2);
});
