import { expect, test } from 'bun:test';

import { eyeAt } from './eye';
import { litInk } from './grid';
import { STILL_EYE_CELLS } from './still-eye';
import eye from './still-eye.json';

const cellsOf = (d: string) =>
  [...d.matchAll(/M\s*(\d+)\s+(\d+)\s*h\s*(\d+)/g)].flatMap(([, x, y, across]) =>
    Array.from({ length: Number(across) }, (_, step) => `${Number(x) + step},${y}`),
  );

test('the start eye as paths has the dots the living eye opens with', () => {
  const { ball, lens, pupil } = eye;
  const drawn = new Map<string, string>();

  for (const [ink, d] of [
    ...Object.entries(ball),
    ['shade', lens.d] as const,
    ...Object.entries(pupil),
  ]) {
    for (const cell of cellsOf(d)) drawn.set(cell, ink);
  }

  const radius = STILL_EYE_CELLS * 0.49;
  const place = (cell: number) => (cell + 0.5 - STILL_EYE_CELLS / 2) / radius;

  for (let y = 0; y < STILL_EYE_CELLS; y++) {
    for (let x = 0; x < STILL_EYE_CELLS; x++) {
      const ink = litInk(eyeAt(place(x), place(y), { x: 0, y: 0 }, 0, radius), x, y);

      expect([x, y, drawn.get(`${x},${y}`)]).toEqual([x, y, ink]);
    }
  }
});
