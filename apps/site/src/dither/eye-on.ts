import { eyeAt, LENS } from '@visor/brand/dither/eye';
import type { Gaze } from '@visor/brand/dither/eye';

import { inkDot } from './dither';
import type { Dot } from './dither';
import { inksOf } from './inks';
import type { Inks } from './inks';

const STILL: Gaze = { x: 0, y: 0 };
const SCAN: Dot = { light: 0.75, ink: 'accent', behind: 'hollow' };

export const eyeOn = (canvas: HTMLCanvasElement, cells: number) => {
  const context = canvas.getContext('2d');
  const radius = cells * 0.49;
  const place = (cell: number) => (cell + 0.5 - cells / 2) / radius;

  const all = Array.from({ length: cells * cells }, (_, at) => {
    const [x, y] = [at % cells, Math.floor(at / cells)];
    const [u, v] = [place(x), place(y)];

    return { x, y, u, v, r: Math.hypot(u, v) };
  });

  const lens = all.filter(({ r }) => r <= LENS);
  let shell: { inks: Inks; image: ImageData } | undefined;

  const shellIn = (inks: Inks) => {
    if (shell?.inks !== inks) {
      const image = new ImageData(cells, cells);

      for (const { x, y, u, v, r } of all) {
        if (r > LENS) inkDot(image, inks, eyeAt(u, v, STILL, 0), x, y);
      }

      shell = { inks, image };
    }

    return shell.image;
  };

  return (look: Gaze, t: number, scan?: number) => {
    const inks = inksOf(canvas);
    const image = new ImageData(new Uint8ClampedArray(shellIn(inks).data), cells);

    for (const { x, y, u, v } of lens) inkDot(image, inks, eyeAt(u, v, look, t), x, y);

    if (scan !== undefined) {
      for (let y = Math.max(0, Math.ceil(scan - 1.2)); y < Math.min(cells, scan + 1.2); y++) {
        for (let x = 0; x < cells; x++) {
          if (Math.hypot(place(x), place(y)) < 0.99) inkDot(image, inks, SCAN, x, y);
        }
      }
    }

    context?.putImageData(image, 0, 0);
  };
};
