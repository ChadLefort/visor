import type { Dot as BrandDot } from '@visor/brand/dither/grid';
import { inkDot } from '@visor/ui/dither/ink-dot';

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
    for (let x = 0; x < width; x++) inkDot(image, inks, at(x, y), x, y);
  }

  context.putImageData(image, 0, 0);
};
