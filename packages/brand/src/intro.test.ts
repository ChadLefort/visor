import { expect, test } from 'bun:test';

import { readingColumn } from './intro';
import cases from './reading.fixtures.json';

test.each(cases)('reads $across of the way across at column $column', ({ across, column }) => {
  expect(readingColumn(across)).toBe(column);
});
