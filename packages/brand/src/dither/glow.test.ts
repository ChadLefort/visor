import { expect, test } from 'bun:test';

import { looseAt } from './glow';
import cases from './loose-dots.fixtures.json';

test('the loose dots sit where the Mac and the phone put them', () => {
  const dots = Array.from({ length: cases.columns * cases.rows }, (_, at) => {
    const [x, y] = [at % cases.columns, Math.floor(at / cases.columns)];
    const dot = looseAt(x, y);

    return dot && { x, y, ...dot };
  }).filter((dot) => dot !== undefined);

  expect(dots).toEqual(cases.dots as typeof dots);
});
