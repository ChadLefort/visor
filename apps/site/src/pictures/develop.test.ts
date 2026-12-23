import { expect, test } from 'bun:test';

import { DEVELOPED, frontsAt } from './develop';

test('a picture comes as dots before any of it turns sharp', () => {
  const early = frontsAt(0.5);

  expect(early.dotted).toBeGreaterThan(0);
  expect(early.sharp).toBe(0);
});

test('a picture ends fully sharp', () => {
  expect(frontsAt(DEVELOPED)).toEqual({ dotted: 1, sharp: 1 });
});
