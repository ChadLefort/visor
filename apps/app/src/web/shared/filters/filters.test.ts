import { describe, expect, test } from 'bun:test';

import { applyFilter, countFilters, includesText, valueOptions } from './filters';

const DEFS = [
  { id: 'even', label: 'Even', test: (value: number) => value % 2 === 0 },
  { id: 'big', label: 'Big', test: (value: number) => value > 2 },
];

const GROUPED = [
  { id: 'one', label: 'One', group: 'Digit', test: (value: number) => value % 10 === 1 },
  { id: 'two', label: 'Two', group: 'Digit', test: (value: number) => value % 10 === 2 },
  { id: 'big', label: 'Big', group: 'Size', test: (value: number) => value > 10 },
];

describe('filters', () => {
  test('counts what each filter leaves and applies the chosen one', () => {
    expect(countFilters(DEFS, [1, 2, 3, 4]).map(({ id, count }) => [id, count])).toEqual([
      ['even', 2],
      ['big', 2],
    ]);
    expect(applyFilter(DEFS, [1, 2, 3, 4], ['even'])).toEqual([2, 4]);
  });

  test('several chosen filters show anything any of them would', () => {
    expect(applyFilter(DEFS, [1, 2, 3, 4], ['even', 'big'])).toEqual([2, 3, 4]);
  });

  test('choices in one group widen it, and separate groups narrow each other', () => {
    const items = [1, 2, 3, 11, 12, 13];

    expect(applyFilter(GROUPED, items, ['one', 'two'])).toEqual([1, 2, 11, 12]);
    expect(applyFilter(GROUPED, items, ['one', 'big'])).toEqual([11]);
    expect(applyFilter(GROUPED, items, ['big', 'two', 'one'])).toEqual([11, 12]);
  });

  test('unknown filters are ignored, and none chosen leaves everything', () => {
    expect(applyFilter(DEFS, [1, 2], ['gone'])).toEqual([1, 2]);
    expect(applyFilter(DEFS, [1, 2], ['gone', 'even'])).toEqual([2]);
    expect(applyFilter(DEFS, [1, 2], [])).toEqual([1, 2]);
  });

  test('lists distinct values by name with their counts', () => {
    expect(valueOptions(['b/x', 'a/y', 'b/x'], (value) => value)).toEqual([
      { id: 'a/y', label: 'a/y', count: 1 },
      { id: 'b/x', label: 'b/x', count: 2 },
    ]);
  });

  test('matches text in any value, ignoring case and missing ones', () => {
    expect(includesText(' Pay ', undefined, 'Retry payment webhooks')).toBe(true);
    expect(includesText('cart', 'Retry payment webhooks')).toBe(false);
  });
});
