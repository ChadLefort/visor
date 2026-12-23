import type { Color } from '@visor/brand/dither/inks';

import { readColors } from './colors';

type GlowDot = { ink: 'accent' | 'dim'; strength: number };

export const paintGlow = (
  canvas: HTMLCanvasElement,
  at: (x: number, y: number) => GlowDot | undefined,
) => {
  const context = canvas.getContext('2d');
  const { width, height } = canvas;

  if (!context) return;

  const color = readColors(canvas);
  const inks: Record<GlowDot['ink'], Color> = { accent: color('--accent'), dim: color('--dim') };
  const image = context.createImageData(width, height);

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const dot = at(x, y);

      if (dot) image.data.set([...inks[dot.ink], dot.strength * 255], (y * width + x) * 4);
    }
  }

  context.putImageData(image, 0, 0);
};
