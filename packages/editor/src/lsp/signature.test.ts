import { expect, test } from 'bun:test';

import { activeRange } from './signature';

test('the active parameter is found by its text or by its offsets', () => {
  const label = 'add(first: number, second: number): number';

  expect(activeRange(label, { label: 'second: number' })).toEqual([19, 33]);
  expect(activeRange(label, { label: [4, 17] })).toEqual([4, 17]);
  expect(activeRange(label, { label: 'gone' })).toBeUndefined();
  expect(activeRange(label, undefined)).toBeUndefined();
});
