import { expect, test } from 'bun:test';

import { eyePixels, pixelOf } from './eye-pixels';
import looks from './eye-pixels.fixtures.json';

const INKS = {
  shell: [1, 0, 0],
  shade: [2, 0, 0],
  hollow: [3, 0, 0],
  accent: [4, 0, 0],
  dim: [5, 0, 0],
} as const;

const LETTERS = new Map([
  [0, '.'],
  [pixelOf(INKS.shell), 's'],
  [pixelOf(INKS.shade), 'd'],
  [pixelOf(INKS.hollow), 'h'],
  [pixelOf(INKS.accent), 'a'],
]);

test('every dot of the eye is where the wall frame puts it', () => {
  for (const { cells, x, y, t, rows } of looks) {
    const pixels = new Uint32Array(cells * cells);

    eyePixels(pixels, cells, INKS)({ x, y }, t);

    const drawn = Array.from(pixels, (pixel) => LETTERS.get(pixel)).join('');

    expect(drawn).toBe(rows.join(''));
  }
});
