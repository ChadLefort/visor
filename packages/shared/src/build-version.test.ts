import { expect, test } from 'bun:test';

import { knownCommit } from './build-version';

test('a known commit comes from a described build or a bare one, never a placeholder', () => {
  expect(knownCommit('0.1.0 (abc123def)')).toBe('abc123def');
  expect(knownCommit('abc123def-dirty')).toBe('abc123def-dirty');
  expect(
    ['0.1.0 (no-commit)', 'no-commit', 'from source', 'unrecorded', undefined].map(knownCommit),
  ).toEqual([undefined, undefined, undefined, undefined, undefined]);
});
