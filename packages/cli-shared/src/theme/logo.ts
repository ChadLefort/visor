import { introFrame, SCAN, SCAN_MS, SENTINEL_REACH, SPHERE } from '@visor/brand/intro';
import { sentinelGrid, sentinelSample, type SentinelTone } from '@visor/brand/sentinel';
import { SENTINEL_STEEL } from '@visor/brand/sentinel-mark';
import { channels } from '@visor/shared/appearance/themes';

// Sentinel in the terminal, shrunk to a square of pixels drawn as half blocks: a column and half a
// line each, so a pixel is about as wide as it's tall. Its eye takes the CLI's accent.

export type Pixel = readonly number[] | null;

// The accent as a pixel, one array for each accent the theme has worn, so a pixel can be told by it.
const accents = new Map<string, readonly number[]>();

const accentPixel = (accent: string) => {
  const pixel = accents.get(accent) ?? channels(accent);

  accents.set(accent, pixel);

  return pixel;
};

/** The eye's glass, which an unlit eye shows where the accent would be. */
const LENS = channels(SENTINEL_STEEL.void);

const glows = (grid: (SentinelTone | undefined)[][], [left, top, right, bottom]: number[]) =>
  grid.slice(top, bottom).some((row) => row.slice(left, right).includes('glow'));

const shrink = (size: number, eyeX: number, eyeY: number, accent: string): Pixel[][] => {
  const step = SPHERE.size / size;
  const grid = sentinelGrid(Math.round(eyeX * step), Math.round(eyeY * step));

  return Array.from({ length: size }, (_, y) =>
    Array.from({ length: size }, (_, x) => {
      const [left, top] = [SPHERE.left + x * step, SPHERE.top + y * step];
      const box = [left, top, left + step, top + step] as const;
      const { alpha, color } = sentinelSample(grid, accent, box);

      if (glows(grid, box.map(Math.round))) return accentPixel(accent);

      return alpha >= 0.5 ? color : null;
    }),
  );
};

const shrunk = new Map<string, Pixel[][]>();

/**
 * Sentinel shrunk to `size` by `size` pixels with its eye in `accent`, null where it's mostly clear, with its eye `eyeX` and
 * `eyeY` whole pixels off centre. A pixel holding any of the eye's core takes the accent whole, so
 * the eye still shows at a few pixels across.
 */
export const markPixels = (accent: string, size: number, eyeX = 0, eyeY = 0) => {
  const key = `${size} ${eyeX} ${eyeY} ${accent}`;
  const pixels = shrunk.get(key) ?? shrink(size, eyeX, eyeY, accent);

  shrunk.set(key, pixels);

  return pixels;
};

const toHex = (pixel: readonly number[]) =>
  `#${pixel.map((value) => Math.round(value).toString(16).padStart(2, '0')).join('')}`;

export type HalfBlock = { char: '▀' | '▄' | ' '; fg?: string; bg?: string };

/** Pixels two rows to a line: the top one in the glyph's colour, the bottom one behind it. */
export const halfBlocks = (pixels: Pixel[][]): HalfBlock[][] =>
  Array.from({ length: Math.ceil(pixels.length / 2) }, (_, line) =>
    (pixels[line * 2] ?? []).map((top, x) => {
      const bottom = pixels[line * 2 + 1]?.[x] ?? null;

      if (top) return { char: '▀', fg: toHex(top), ...(bottom ? { bg: toHex(bottom) } : {}) };

      return bottom ? { char: '▄', fg: toHex(bottom) } : { char: ' ' };
    }),
  );

export const FRAME_MS = 16;

// The app's loader and launch intro move the eye in mark pixels across a 64 pixel grid; the CLI
// scales those moves to its own pixels, a whole one at a time and at least one so the eye still looks.
const eyeReach = (size: number, per16: number) => Math.max(1, Math.floor((size * per16) / 16));

/** How far the eye of a mark `size` pixels across has looked to the side `ms` into its scan. */
export const scanEye = (ms: number, size: number) => {
  const at = SCAN[Math.floor(((ms % SCAN_MS) / SCAN_MS) * SCAN.length)] ?? 0;

  return Math.round((at / SENTINEL_REACH) * eyeReach(size, 3)) + 0;
};

/** Sentinel at `size` pixels across, its eye in `accent`, `ms` into the launch intro the app plays too. */
export const introPixels = (accent: string, ms: number, size: number): Pixel[][] => {
  const { lit, eye } = introFrame(ms);
  const eyeColor = accentPixel(accent);

  return markPixels(accent, size, Math.round((eye / SENTINEL_REACH) * eyeReach(size, 3)) + 0).map(
    (row) => row.map((pixel) => (pixel === eyeColor && !lit ? LENS : pixel)),
  );
};
