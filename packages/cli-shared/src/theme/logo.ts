import { NativeImage, resolveImageRenderProtocol } from '@opentui/core';
import type { TerminalCapabilities } from '@opentui/core';
import { MASCOT_REACH, SCAN, SCAN_MS } from '@visor/brand/intro';
import {
  MASCOT_GLOW,
  MASCOT_SIZE,
  mascotBounds,
  mascotCentre,
  mascotGrid,
  mascotSample,
  toneColor,
} from '@visor/brand/mascot';
import type { MascotTone } from '@visor/brand/mascot';
import { MASCOT_STEEL } from '@visor/brand/mascot-mark';
import { channels } from '@visor/shared/appearance/themes';

export type Pixel = readonly number[] | null;

type PixelResolution = { width: number; height: number } | null | undefined;

const accents = new Map<string, readonly number[]>();

const accentPixel = (accent: string) => {
  const pixel = accents.get(accent) ?? channels(accent);

  accents.set(accent, pixel);

  return pixel;
};

const GLINT = channels(MASCOT_STEEL.spec);

const bounds = mascotBounds();
const [CENTRE_X, CENTRE_Y] = mascotCentre();

const SPHERE = {
  left: bounds.left,
  top: bounds.top,
  size: Math.max(bounds.right - bounds.left, bounds.bottom - bounds.top),
};

const SPHERE_RADIUS = SPHERE.size / 2;

const hasTone = (
  grid: (MascotTone | undefined)[][],
  [left, top, right, bottom]: number[],
  tone: MascotTone,
) => grid.slice(top, bottom).some((row) => row.slice(left, right).includes(tone));

const shrink = (size: number, eyeX: number, eyeY: number, accent: string): Pixel[][] => {
  const step = SPHERE.size / size;
  const grid = mascotGrid(Math.round(eyeX * step), Math.round(eyeY * step));

  return Array.from({ length: size }, (_, y) =>
    Array.from({ length: size }, (_, x) => {
      const [left, top] = [SPHERE.left + x * step, SPHERE.top + y * step];
      const box = [left, top, left + step, top + step] as const;
      const rounded = box.map(Math.round);

      if (hasTone(grid, rounded, 'glow')) return accentPixel(accent);

      if (size >= 16 && hasTone(grid, rounded, 'spec')) return GLINT;

      const { alpha, color } = mascotSample(grid, accent, box);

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

export const FRAME_MS = 50;

const SIZES = [24, 16];

export const markSize = (width: number, height: number) =>
  SIZES.find((size) => size <= width - 8 && size / 2 <= height - 4) ?? 8;

const IMAGE_SCALE = 4;
const IMAGE_SIDE = MASCOT_SIZE * IMAGE_SCALE;
const IMAGE_MARK_COLS = 16;

export const supportsPixelLogo = (
  capabilities: TerminalCapabilities | null,
  hasResolution: boolean,
) => resolveImageRenderProtocol('auto', capabilities, hasResolution) !== 'blocks';

export const cellAspectRatio = (
  resolution: PixelResolution,
  terminalWidth?: number,
  terminalHeight?: number,
) => {
  if (
    !resolution ||
    !terminalWidth ||
    !terminalHeight ||
    resolution.width <= 0 ||
    resolution.height <= 0
  ) {
    return 2;
  }

  const cellWidth = resolution.width / terminalWidth;
  const cellHeight = resolution.height / terminalHeight;

  return cellWidth > 0 && cellHeight > 0 ? cellHeight / cellWidth : 2;
};

export const imageMarkSize = (width: number, height: number, cellAspect = 2) => {
  const maxCols = Math.max(2, width - 4);
  const maxRows = Math.max(1, height - 2);
  const cols = Math.min(IMAGE_MARK_COLS, maxCols, Math.max(2, Math.round(maxRows * cellAspect)));
  const rows = Math.max(1, Math.min(maxRows, Math.round(cols / cellAspect)));

  return { width: cols, height: rows };
};

export const isDarkColor = (hex: string) =>
  channels(hex).reduce((total, value) => total + value, 0) < 384;

const haloAlpha = (gx: number, gy: number, dark: boolean) => {
  const beyond = Math.hypot(gx - CENTRE_X, gy - CENTRE_Y) - SPHERE_RADIUS;

  if (beyond < 0) return 0;

  const wideReach = MASCOT_SIZE * MASCOT_GLOW.wide.reach;
  const tightReach = MASCOT_SIZE * MASCOT_GLOW.tight.reach;
  const wideStrength = (dark ? MASCOT_GLOW.wide.dark : MASCOT_GLOW.wide.light) / 100;
  const tightStrength = (dark ? MASCOT_GLOW.tight.dark : MASCOT_GLOW.tight.light) / 100;
  const wide = beyond < wideReach ? (1 - beyond / wideReach) ** 2 * wideStrength : 0;
  const tight = beyond < tightReach ? (1 - beyond / tightReach) ** 2 * tightStrength : 0;

  return Math.min(255, Math.round((wide + tight * (1 - wide)) * 255));
};

const mascotRgba = (accent: string, eyeX = 0, dark = true) => {
  const grid = mascotGrid(eyeX, 0);
  const [ar = 0, ag = 0, ab = 0] = accentPixel(accent);
  const toneRgba = new Map<MascotTone, readonly number[]>();
  const data = new Uint8Array(IMAGE_SIDE * IMAGE_SIDE * 4);

  for (let py = 0; py < IMAGE_SIDE; py++) {
    const gy = Math.floor(py / IMAGE_SCALE);
    const gridRow = grid[gy];

    for (let px = 0; px < IMAGE_SIDE; px++) {
      const gx = Math.floor(px / IMAGE_SCALE);
      const tone = gridRow?.[gx];
      const offset = (py * IMAGE_SIDE + px) * 4;

      if (tone) {
        let rgb = toneRgba.get(tone);

        if (!rgb) {
          rgb = channels(toneColor(tone, accent));
          toneRgba.set(tone, rgb);
        }

        data[offset] = rgb[0] ?? 0;
        data[offset + 1] = rgb[1] ?? 0;
        data[offset + 2] = rgb[2] ?? 0;
        data[offset + 3] = 255;
      } else {
        const alpha = haloAlpha((px + 0.5) / IMAGE_SCALE, (py + 0.5) / IMAGE_SCALE, dark);

        if (alpha > 0) {
          data[offset] = ar;
          data[offset + 1] = ag;
          data[offset + 2] = ab;
          data[offset + 3] = alpha;
        }
      }
    }
  }

  return { data, width: IMAGE_SIDE, height: IMAGE_SIDE };
};

let cachedImageTheme = '';
const cachedImages = new Map<number, NativeImage>();

export const mascotImage = (accent: string, eyeX = 0, dark = true): NativeImage => {
  const themeKey = `${accent} ${dark ? 1 : 0}`;

  if (cachedImageTheme !== themeKey) {
    for (const image of cachedImages.values()) image.dispose();

    cachedImages.clear();
    cachedImageTheme = themeKey;
  }

  let image = cachedImages.get(eyeX);

  if (!image) {
    const { data, width, height } = mascotRgba(accent, eyeX, dark);

    image = NativeImage.fromRgba(data, width, height);
    cachedImages.set(eyeX, image);
  }

  return image;
};

const eyeReach = (size: number, per16: number) => Math.max(1, Math.floor((size * per16) / 16));

export const scanMarkEye = (ms: number) =>
  SCAN[Math.floor(((ms % SCAN_MS) / SCAN_MS) * SCAN.length)] ?? 0;

export const scanEye = (ms: number, size: number) =>
  Math.round((scanMarkEye(ms) / MASCOT_REACH) * eyeReach(size, 3)) + 0;
