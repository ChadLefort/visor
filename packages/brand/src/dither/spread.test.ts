import { expect, test } from 'bun:test';

import { spreadAt } from './spread';

const SIDE = 48;

const lit = (light: number) => {
  let dots = 0;

  for (let y = 0; y < SIDE; y++) {
    for (let x = 0; x < SIDE; x++) if (light > spreadAt(x, y)) dots++;
  }

  return dots / (SIDE * SIDE);
};

test('as many dots light as the brightness asks for', () => {
  for (const light of [0.05, 0.25, 0.5, 0.9]) expect(lit(light)).toBeCloseTo(light, 2);
});

test('dim dots stay apart', () => {
  for (let y = 0; y < SIDE; y++) {
    for (let x = 0; x < SIDE; x++) {
      if (0.05 > spreadAt(x, y)) expect(0.05 > spreadAt(x + 1, y)).toBe(false);
    }
  }
});
