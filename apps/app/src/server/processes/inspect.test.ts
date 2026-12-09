import { expect, test } from 'bun:test';

import { lsofPaths } from './inspect';

test('lsofPaths reads the name lines of lsof field output', () => {
  expect(lsofPaths('p1539\nfcwd\nn/work/project\n')).toEqual(['/work/project']);
  expect(lsofPaths('p1539\nfcwd\n')).toEqual([]);
});
