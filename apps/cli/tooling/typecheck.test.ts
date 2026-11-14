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

it('shares strict no-emit checks without mixing browser and terminal JSX', async () => {
  const app = await readConfig('apps/app/tsconfig.json');

  expect(app.options.jsxImportSource).toBeUndefined();
  expect(app.options.lib).toContain('lib.dom.d.ts');

  for (const path of ['packages/cli-shared', 'apps/cli']) {
    const cli = await readConfig(`${path}/tsconfig.json`);

    expect(cli.options.jsxImportSource).toBe('@opentui/react');
    expect(cli.options.isolatedModules).toBe(true);
    expect(cli.options.forceConsistentCasingInFileNames).toBe(true);
    expect(cli.options.declaration).toBeUndefined();
    expect(cli.options.outDir).toBeUndefined();
    expect(cli.options.strict).toBe(true);
    expect(cli.options.noEmit).toBe(true);
    expect(cli.options.moduleResolution).toBe(app.options.moduleResolution);
  }

  expect(app.options.strict).toBe(true);
  expect(app.options.noEmit).toBe(true);
  // Tooling compiles a terminal UI fixture, so it takes the CLIs' JSX.
  expect((await readConfig('apps/cli/tooling/tsconfig.json')).options.jsxImportSource).toBe(
    '@opentui/react',
  );
});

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
