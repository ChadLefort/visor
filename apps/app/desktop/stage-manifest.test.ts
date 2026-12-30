import { expect, test } from 'bun:test';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { temporaryDirectories } from '@visor/testing/temporary/temporary.fixture';

import { runtimePackages } from './stage-manifest';

const temporary = temporaryDirectories('pi-runtime-packages-');

const source = join(import.meta.dir, '..');

test('runtime packages must be declared dependencies, and leave out the Copilot language server', async () => {
  const directory = await temporary();

  const packages = await runtimePackages(join(source, '../..'));

  expect(packages.filter((name) => name.includes('copilot'))).toEqual([]);
  expect(packages).toContain('zod');

  await writeFile(join(directory, 'package.json'), JSON.stringify({ dependencies: {} }));
  await expect(runtimePackages(directory)).rejects.toThrow('not a declared dependency');
});
