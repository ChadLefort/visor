import type { Gaze } from '@visor/brand/dither/eye';
import { eyePixels } from '@visor/brand/dither/eye-pixels';

import { readSentinelInks } from './colors';
import { inkDot } from './ink-dot';

const SCAN = { light: 0.75, ink: 'accent', behind: 'hollow' } as const;

export const eyeOn = (canvas: HTMLCanvasElement, cells: number) => {
  const context = canvas.getContext('2d');

  if (!context) return () => {};

  const radius = cells * 0.49;
  const place = (cell: number) => (cell + 0.5 - cells / 2) / radius;
  const inks = readSentinelInks(canvas);
  const image = new ImageData(cells, cells);
  const pixels = new Uint32Array(image.data.buffer);
  const paint = eyePixels(pixels, cells, inks);
  const shell = pixels.slice();

  return (look: Gaze, t: number, scan?: number) => {
    pixels.set(shell);
    paint(look, t);

    if (scan !== undefined) {
      for (let y = Math.max(0, Math.ceil(scan - 1.2)); y < Math.min(cells, scan + 1.2); y++) {
        for (let x = 0; x < cells; x++) {
          if (Math.hypot(place(x), place(y)) < 0.99) inkDot(image, inks, SCAN, x, y);
        }
      }
    }

    context.putImageData(image, 0, 0);
  };
};
