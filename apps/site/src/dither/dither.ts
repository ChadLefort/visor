import { litInk } from '@visor/brand/dither/grid';
import type { Dot as BrandDot } from '@visor/brand/dither/grid';

import type { Ink, Inks } from './inks';

export type Dot = BrandDot<Ink>;

export const inkDot = (
  image: ImageData,
  inks: Inks,
  dot: Dot | undefined,
  x: number,
  y: number,
) => {
  const ink = litInk(dot, x, y);

  if (!ink) return;

  const [red, green, blue] = inks[ink];
  const place = (y * image.width + x) * 4;

  image.data[place] = red;
  image.data[place + 1] = green;
  image.data[place + 2] = blue;
  image.data[place + 3] = 255;
};

export const dither = (
  canvas: HTMLCanvasElement,
  inks: Inks,
  at: (x: number, y: number) => Dot | undefined,
) => {
  const context = canvas.getContext('2d');

  if (!context) return;

  const { width, height } = canvas;
  const image = context.createImageData(width, height);

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) inkDot(image, inks, at(x, y), x, y);
  }

  context.putImageData(image, 0, 0);
};
