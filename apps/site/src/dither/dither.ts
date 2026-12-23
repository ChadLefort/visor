import { litInk } from '@visor/brand/dither/grid';
import type { Dot as BrandDot } from '@visor/brand/dither/grid';

import type { Ink, Inks } from './inks';

export type Dot = BrandDot<Ink>;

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
    for (let x = 0; x < width; x++) {
      const ink = litInk(at(x, y), x, y);

      if (!ink) continue;

      const [red, green, blue] = inks[ink];
      const place = (y * width + x) * 4;

      image.data[place] = red;
      image.data[place + 1] = green;
      image.data[place + 2] = blue;
      image.data[place + 3] = 255;
    }
  }

  context.putImageData(image, 0, 0);
};
