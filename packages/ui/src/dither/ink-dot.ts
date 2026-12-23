import { litInk } from '@visor/brand/dither/grid';
import type { Dot } from '@visor/brand/dither/grid';
import type { Color } from '@visor/brand/dither/inks';

export const inkDot = <Ink extends string>(
  image: ImageData,
  inks: Record<Ink, Color>,
  dot: Dot<Ink> | undefined,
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
