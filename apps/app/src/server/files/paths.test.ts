import { expect, test } from 'bun:test';

import { contains } from './paths';

test.each([
  ['/work', '/work', true],
  ['/work', '/work/src/a.ts', true],
  ['/work/', '/work/../work/src', true],
  ['/work', '/work/..notes', true],
  ['/work', '/workshop', false],
  ['/work', '/', false],
  ['/work', '/work/../etc', false],
])('contains(%s, %s) is %p', (folder, target, inside) => {
  expect(contains(folder, target)).toBe(inside);
});
