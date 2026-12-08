import { expect, test } from 'bun:test';

import { freeSpot, overlapping } from './grid';

const box = (id: string, x: number, y: number, w: number, h: number) => ({ id, x, y, w, h });

test('marks every card that overlaps another', () => {
  expect(overlapping([box('a', 0, 1, 4, 4), box('b', 3, 3, 2, 2), box('c', 8, 1, 2, 2)])).toEqual(
    new Set(['a', 'b']),
  );
});

test('finds the first free spot row by row, starting from a spot, or none', () => {
  const taken = [box('a', 0, 0, 8, 2), box('b', 8, 0, 4, 1)];
  const grid = { columns: 12, rows: 4 };

  expect(freeSpot(taken, { w: 4, h: 1 }, grid, { x: 0, y: 0 })).toEqual({ x: 8, y: 1 });
  expect(freeSpot(taken, { w: 4, h: 1 }, grid, { x: 9, y: 1 })).toEqual({ x: 0, y: 2 });
  expect(freeSpot(taken, { w: 12, h: 3 }, grid, { x: 0, y: 0 })).toBeUndefined();
});
