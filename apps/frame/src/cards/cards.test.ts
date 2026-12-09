import { expect, it } from 'bun:test';

import { sparkPaths } from './graph';

it("draws a day's readings as a smooth curve that never overshoots, with a flat area under it", () => {
  const day = [
    [0, 70.7],
    [3600, 71.7],
    [7200, 71.2],
  ] as const;

  const paths = sparkPaths(day);

  expect(paths?.line).toBe('M 0 36 C 16.7 25.3 33.3 4 50 4 C 66.7 4 83.3 14.7 100 20');
  expect(paths?.area).toBe(`${paths?.line} L 100 40 L 0 40 Z`);
  expect(paths?.low).toBe(70.7);
  expect(sparkPaths([[0, 1]])).toBeUndefined();
  expect(
    sparkPaths([
      [0, 5],
      [60, 5],
    ])?.line,
  ).toBe('M 0 36 C 33.3 36 66.7 36 100 36');
});
