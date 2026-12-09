import { expect, test } from 'bun:test';
import { join } from 'node:path';

import { UNTRACEABLE } from './untraceable-paths';

const modules = join(import.meta.dir, '../../../node_modules');

test('every path the tracer cannot see is still where the stage copies it from', () => {
  const missing = Object.values(UNTRACEABLE)
    .flatMap(({ scripts = [], imports = [], files = [] }) => [...scripts, ...imports, ...files])
    .filter((pattern) => [...new Bun.Glob(pattern).scanSync({ cwd: modules })].length === 0);

  expect(missing).toEqual([]);
});
