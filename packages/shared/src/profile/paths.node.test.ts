import { expect, test } from 'bun:test';

import { contains as within } from './paths.node';

test.each([
  ['/work', '/work', true],
  ['/work', '/work/src/a.ts', true],
  ['/work/', '/work/../work/src', true],
  ['/work', '/work/..notes', true],
  ['/work', '/workshop', false],
  ['/work', '/', false],
  ['/work', '/work/../etc', false],
])('within(%s, %s) is %p', (folder, target, inside) => {
  expect(within(folder, target)).toBe(inside);
});
