import { expect, test } from 'bun:test';

import { formatBytes } from './bytes';

test('bytes read in the largest binary unit under 1000', () => {
  expect(formatBytes(2150 * 1024 ** 2)).toBe('2.1 GB');
  expect(formatBytes(0)).toBe('0 B');
  expect(formatBytes(1000)).toBe('1 KB');
});
