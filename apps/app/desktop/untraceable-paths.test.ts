import { expect, test } from 'bun:test';
import { join } from 'node:path';

import { UNTRACEABLE } from './untraceable-paths';

const modules = join(import.meta.dir, '../../../node_modules');

test('every path the stage copies or leaves out by hand is still in its package', () => {
  const missing = Object.values(UNTRACEABLE)
    .flatMap(({ scripts = [], imports = [], files = [], unopened = [] }) => [
      ...scripts,
      ...imports,
      ...files,
      ...unopened,
    ])
    .filter((pattern) => [...new Bun.Glob(pattern).scanSync({ cwd: modules })].length === 0);

  expect(missing).toEqual([]);
});
