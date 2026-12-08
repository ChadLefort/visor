import { afterAll, expect, it } from 'bun:test';
import { resolve } from 'node:path';

import { API } from 'typescript/async';

const api = new API();

afterAll(() => api.close());

const readConfig = async (path: string) => {
  const config = await api.parseConfigFile(resolve(import.meta.dir, '../../..', path));

  expect(config.errors).toEqual([]);

  return config;
};

it('checks the CLI, the launcher and tests in the same project', async () => {
  const config = await readConfig('apps/cli/tsconfig.json');
  const directory = resolve(import.meta.dir, '..');
  const files: string[] = config.fileNames;

  expect(files).toContain(resolve(directory, 'bin/visor.ts'));
  expect(files).toContain(resolve(directory, 'src/index.ts'));
  expect(
    files.some((file) => file.startsWith(`${directory}/src/`) && file.endsWith('.test.ts')),
  ).toBe(true);
});
