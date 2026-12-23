import type { Color } from '../dither/colors';
import { clamp } from '../dither/dither';

const FINER = 2;
const QUIET = 0.16;
const FILLED = 0.5;
const TONE = 0.56;

export interface Cells {
  columns: number;
  rows: number;
  paper: Color;
  light: Float32Array;
  tint: Uint8ClampedArray;
  behind: Uint8ClampedArray;
}

const pixelsOf = (image: HTMLImageElement, width: number, height: number) => {
  const canvas = document.createElement('canvas');

  canvas.width = width;
  canvas.height = height;

  const context = canvas.getContext('2d', { willReadFrequently: true });

  if (!context) return new Uint8ClampedArray(width * height * 4);

  context.imageSmoothingQuality = 'high';
  context.drawImage(image, 0, 0, width, height);

  return context.getImageData(0, 0, width, height).data;
};

const commonest = (pixels: Uint8ClampedArray): Color => {
  const seen = new Map<number, number>();
  let [most, best] = [0, 0];

  for (let at = 0; at < pixels.length; at += 28) {
    const shade = ((pixels[at] ?? 0) << 16) | ((pixels[at + 1] ?? 0) << 8) | (pixels[at + 2] ?? 0);
    const count = (seen.get(shade) ?? 0) + 1;

    seen.set(shade, count);

    if (count > most) [most, best] = [count, shade];
  }

  return [best >> 16, (best >> 8) & 255, best & 255];
};

export const cellsOf = (image: HTMLImageElement, columns: number, rows: number): Cells => {
  const pixels = pixelsOf(image, columns * FINER, rows * FINER);
  const paper = commonest(pixels);
  const dark = Math.max(...paper) < 128;
  const light = new Float32Array(columns * rows);
  const tint = new Uint8ClampedArray(columns * rows * 3);
  const behind = new Uint8ClampedArray(columns * rows * 3);
  const across = columns * FINER * 4;

  for (let at = 0; at < light.length; at++) {
    const corner = Math.floor(at / columns) * FINER * across + (at % columns) * FINER * 4;
    let [strongest, total, from] = [-1, 0, corner];

    for (const pixel of [corner, corner + 4, corner + across, corner + across + 4]) {
      const away = Math.max(
        Math.abs((pixels[pixel] ?? 0) - paper[0]),
        Math.abs((pixels[pixel + 1] ?? 0) - paper[1]),
        Math.abs((pixels[pixel + 2] ?? 0) - paper[2]),
      );

      total += away / 1020;

      if (away > strongest) [strongest, from] = [away, pixel];
    }

    const contrast = strongest / 255;

    const lift = dark
      ? 232 / Math.max(pixels[from] ?? 0, pixels[from + 1] ?? 0, pixels[from + 2] ?? 0, 1)
      : 1;

    light[at] = total > FILLED ? total * TONE : clamp((contrast - QUIET) * 1.5) * 0.9;

    for (let channel = 0; channel < 3; channel++) {
      const color = pixels[from + channel] ?? 0;

      tint[at * 3 + channel] = color * lift;
      behind[at * 3 + channel] = contrast < QUIET ? color : (paper[channel] ?? 0);
    }
  }

  return { columns, rows, paper, light, tint, behind };
};
