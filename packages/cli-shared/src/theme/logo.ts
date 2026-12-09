import { introFrame, MASCOT_REACH, SCAN, SCAN_MS } from '@visor/brand/intro';
import { mascotBounds, mascotGrid, mascotSample } from '@visor/brand/mascot';
import type { MascotTone } from '@visor/brand/mascot';
import { MASCOT_STEEL } from '@visor/brand/mascot-mark';
import { channels } from '@visor/shared/appearance/themes';

export type Pixel = readonly number[] | null;

// The accent as a pixel, one array for each accent the theme has worn, so a pixel can be told by it.
const accents = new Map<string, readonly number[]>();

const accentPixel = (accent: string) => {
  const pixel = accents.get(accent) ?? channels(accent);

  accents.set(accent, pixel);

  return pixel;
};

const LENS = channels(MASCOT_STEEL.void);

const bounds = mascotBounds();

const SPHERE = {
  left: bounds.left,
  top: bounds.top,
  size: Math.max(bounds.right - bounds.left, bounds.bottom - bounds.top),
};

const glows = (grid: (MascotTone | undefined)[][], [left, top, right, bottom]: number[]) =>
  grid.slice(top, bottom).some((row) => row.slice(left, right).includes('glow'));

const shrink = (size: number, eyeX: number, eyeY: number, accent: string): Pixel[][] => {
  const step = SPHERE.size / size;
  const grid = mascotGrid(Math.round(eyeX * step), Math.round(eyeY * step));

  return Array.from({ length: size }, (_, y) =>
    Array.from({ length: size }, (_, x) => {
      const [left, top] = [SPHERE.left + x * step, SPHERE.top + y * step];
      const box = [left, top, left + step, top + step] as const;
      const { alpha, color } = mascotSample(grid, accent, box);

      if (glows(grid, box.map(Math.round))) return accentPixel(accent);

      return alpha >= 0.5 ? color : null;
    }),
  );
};

const shrunk = new Map<string, Pixel[][]>();

/**
 * The mascot shrunk to `size` by `size` pixels with its eye in `accent`, null where it's mostly clear, with its eye `eyeX` and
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

export const halfBlocks = (pixels: Pixel[][]): HalfBlock[][] =>
  Array.from({ length: Math.ceil(pixels.length / 2) }, (_, line) =>
    (pixels[line * 2] ?? []).map((top, x) => {
      const bottom = pixels[line * 2 + 1]?.[x] ?? null;

      if (top) return { char: '▀', fg: toHex(top), ...(bottom ? { bg: toHex(bottom) } : {}) };

      return bottom ? { char: '▄', fg: toHex(bottom) } : { char: ' ' };
    }),
  );

export const FRAME_MS = 16;

// As many pixels across as fit with room around it, fewer in a small terminal. Past 40 each pixel
// covers less than one and a quarter of the mark's, too few to smooth its dithered shading.
const SIZES = [40, 32, 24, 16];

export const markSize = (width: number, height: number) =>
  SIZES.find((size) => size <= width - 8 && size / 2 <= height - 4) ?? 8;

// The app's loader and launch intro move the eye in mark pixels across a 64 pixel grid; the CLI
// scales those moves to its own pixels, a whole one at a time and at least one so the eye still looks.
const eyeReach = (size: number, per16: number) => Math.max(1, Math.floor((size * per16) / 16));

export const scanEye = (ms: number, size: number) => {
  const at = SCAN[Math.floor(((ms % SCAN_MS) / SCAN_MS) * SCAN.length)] ?? 0;

  return Math.round((at / MASCOT_REACH) * eyeReach(size, 3)) + 0;
};

export const introPixels = (accent: string, ms: number, size: number): Pixel[][] => {
  const { lit, eye } = introFrame(ms);
  const eyeColor = accentPixel(accent);

  return markPixels(accent, size, Math.round((eye / MASCOT_REACH) * eyeReach(size, 3)) + 0).map(
    (row) => row.map((pixel) => (pixel === eyeColor && !lit ? LENS : pixel)),
  );
};
