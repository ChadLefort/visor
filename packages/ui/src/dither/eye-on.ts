import { eyeAt, LENS } from '@visor/brand/dither/eye';
import type { Gaze } from '@visor/brand/dither/eye';

import { readSentinelInks } from './colors';
import { inkDot } from './ink-dot';

const AHEAD: Gaze = { x: 0, y: 0 };
const SCAN = { light: 0.75, ink: 'accent', behind: 'hollow' } as const;

export const eyeOn = (canvas: HTMLCanvasElement, cells: number) => {
  const context = canvas.getContext('2d');

  if (!context) return () => {};

  const radius = cells * 0.49;
  const place = (cell: number) => (cell + 0.5 - cells / 2) / radius;

  const all = Array.from({ length: cells * cells }, (_, at) => {
    const [x, y] = [at % cells, Math.floor(at / cells)];
    const [u, v] = [place(x), place(y)];

    return { x, y, u, v, r: Math.hypot(u, v) };
  });

  const lens = all.filter(({ r }) => r <= LENS);
  const inks = readSentinelInks(canvas);
  const shell = new ImageData(cells, cells);

  for (const { x, y, u, v, r } of all) {
    if (r > LENS) inkDot(shell, inks, eyeAt(u, v, AHEAD, 0), x, y);
  }

  return (look: Gaze, t: number, scan?: number) => {
    const image = new ImageData(new Uint8ClampedArray(shell.data), cells);

    for (const { x, y, u, v } of lens) inkDot(image, inks, eyeAt(u, v, look, t), x, y);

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
