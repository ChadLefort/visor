import { NativeImage } from '@opentui/core';
import { SCAN, SCAN_MS } from '@visor/brand/intro';
import { inkColors, MASCOT_GLOW, mascotGrid } from '@visor/brand/mascot';
import { MASCOT_SIZE, MASCOT_SPHERE } from '@visor/brand/mascot-mark';
import { channels } from '@visor/shared/appearance/themes';

type PixelResolution = { width: number; height: number } | null | undefined;

const SPHERE_RADIUS = MASCOT_SPHERE / 2;

const IMAGE_SCALE = 4;
const IMAGE_SIDE = MASCOT_SIZE * IMAGE_SCALE;
const IMAGE_MARK_COLS = 16;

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
  const beyond = Math.hypot(gx - MASCOT_SIZE / 2, gy - MASCOT_SIZE / 2) - SPHERE_RADIUS;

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
  const dots = inkColors(mascotGrid(eyeX, 0), accent);
  const [ar = 0, ag = 0, ab = 0] = channels(accent);
  const data = new Uint8Array(IMAGE_SIDE * IMAGE_SIDE * 4);

  for (let py = 0; py < IMAGE_SIDE; py++) {
    const gy = Math.floor(py / IMAGE_SCALE);
    const dotRow = dots[gy];

    for (let px = 0; px < IMAGE_SIDE; px++) {
      const gx = Math.floor(px / IMAGE_SCALE);
      const dot = dotRow?.[gx];
      const offset = (py * IMAGE_SIDE + px) * 4;

      if (dot) {
        data.set([...dot, 255], offset);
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

export const scanMarkEye = (ms: number) =>
  SCAN[Math.floor(((ms % SCAN_MS) / SCAN_MS) * SCAN.length)] ?? 0;
