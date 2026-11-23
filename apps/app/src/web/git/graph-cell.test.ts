import { expect, test } from 'bun:test';

import { LANE_WIDTH, segmentPath } from './graph-cell';

const numbers = (path: string) => path.match(/[\d.]+/g)?.map(Number) ?? [];

test('a line that stays in its lane runs straight down its half of the row', () => {
  const [x, top, bottom] = numbers(
    segmentPath({ from: 2, to: 2, half: 'bottom', color: 'blue' }, 40),
  );

  expect(x).toBe(2.5 * LANE_WIDTH);
  expect([top, bottom]).toEqual([20, 40]);
});

test('a fork leaves its lane at the top edge and reaches the other lane by the middle', () => {
  const points = numbers(segmentPath({ from: 0, to: 3, half: 'top', color: 'green' }, 40));

  expect(points.slice(0, 2)).toEqual([LANE_WIDTH / 2, 0]);
  expect(points.slice(-2)).toEqual([3.5 * LANE_WIDTH, 20]);
});
