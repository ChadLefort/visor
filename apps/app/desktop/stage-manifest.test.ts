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

test('runtime packages must be declared dependencies and select only the target platform language server', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'pi-runtime-packages-'));
  const root = await Bun.file(join(source, 'package.json')).json();
  const cli = await Bun.file(join(source, '../../packages/cli-shared/package.json')).json();
  const dependencies = { ...root.dependencies, ...cli.dependencies };

  try {
    await writeFile(
      join(directory, 'package.json'),
      JSON.stringify({ dependencies, optionalDependencies: root.optionalDependencies }),
    );

    const mac = await runtimePackages(directory, 'macos-arm64');
    const linux = await runtimePackages(directory, 'linux-x64');

    expect(mac).toContain('@github/copilot-language-server-darwin-arm64');
    expect(mac).not.toContain('@github/copilot-language-server-linux-x64');
    expect(linux).toContain('@github/copilot-language-server-linux-x64');
    expect(linux).not.toContain('@github/copilot-language-server-darwin-arm64');
    expect(mac).toContain('@devcontainers/cli');
    expect(mac).toContain('zod');

    await writeFile(join(directory, 'package.json'), JSON.stringify({ dependencies: {} }));
    await expect(runtimePackages(directory, 'macos-arm64')).rejects.toThrow(
      'not a declared dependency',
    );
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
