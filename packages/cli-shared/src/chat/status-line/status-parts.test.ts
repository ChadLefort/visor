import { expect, test } from 'bun:test';

import { fittingParts } from './status-parts';

const part = (id: string, rank: number, width: number) => ({
  id,
  rank,
  spans: [{ text: 'x'.repeat(width), color: '#ffffff' }],
});

const PARTS = [
  part('state', 0, 1),
  part('branch', 5, 20),
  part('model', 1, 15),
  part('limits', 6, 10),
];

test('drops the least important parts first, and keeps the rest in order', () => {
  const names = (room: number) => fittingParts(PARTS, room).map(({ id }) => id);

  expect(names(55)).toEqual(['state', 'branch', 'model', 'limits']);
  expect(names(54)).toEqual(['state', 'branch', 'model']);
  expect(names(30)).toEqual(['state', 'model']);
  expect(names(0)).toEqual(['state']);
});
