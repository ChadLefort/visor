import { expect, test } from 'bun:test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { runtimePackages, stageRelease } from './stage-manifest';

const source = join(import.meta.dir, '..');

test('the release is one app, Visor, with its manifest and skills', () => {
  expect(stageRelease()).toMatchObject({
    title: 'Visor',
    skills: expect.arrayContaining(['visor-cli']),
    manifest: { providers: expect.any(Array) },
  });
});

test('runtime packages must be declared dependencies, and leave out the Copilot language server', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'pi-runtime-packages-'));
  const root = await Bun.file(join(source, 'package.json')).json();
  const cli = await Bun.file(join(source, '../../packages/cli-shared/package.json')).json();
  const dependencies = { ...root.dependencies, ...cli.dependencies };

  try {
    await writeFile(
      join(directory, 'package.json'),
      JSON.stringify({ dependencies, optionalDependencies: root.optionalDependencies }),
    );

    const packages = await runtimePackages(directory);

    expect(packages.filter((name) => name.includes('copilot'))).toEqual([]);
    expect(packages).toContain('@devcontainers/cli');
    expect(packages).toContain('zod');

    await writeFile(join(directory, 'package.json'), JSON.stringify({ dependencies: {} }));
    await expect(runtimePackages(directory)).rejects.toThrow('not a declared dependency');
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
