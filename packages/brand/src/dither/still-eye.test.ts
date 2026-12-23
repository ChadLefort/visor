import { expect, test } from 'bun:test';

import { STILL_EYE_CELLS, stillEyeAt, stillEyePaths } from './still-eye';

const cellsOf = (d: string) =>
  [...d.matchAll(/M\s*(\d+)\s+(\d+)\s*h\s*(\d+)/g)].flatMap(([, x, y, across]) =>
    Array.from({ length: Number(across) }, (_, step) => `${Number(x) + step},${y}`),
  );

test('the start eye as paths has the dots the living eye opens with', () => {
  const { ball, lens, pupil } = stillEyePaths();
  const drawn = new Map<string, string>();

  for (const { ink, d } of [...ball, { ink: 'shade', d: lens.d }, ...pupil]) {
    for (const cell of cellsOf(d)) drawn.set(cell, ink);
  }

  const at = stillEyeAt(STILL_EYE_CELLS);

  for (let y = 0; y < STILL_EYE_CELLS; y++) {
    for (let x = 0; x < STILL_EYE_CELLS; x++) {
      expect([x, y, drawn.get(`${x},${y}`)]).toEqual([x, y, at(x, y)?.ink]);
    }
  }
});
