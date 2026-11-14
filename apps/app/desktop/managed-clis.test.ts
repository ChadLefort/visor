import { expect, test } from 'bun:test';
import { mkdtemp, realpath, rm, stat, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { bundleManagedClis } from './managed-clis';
import { copyProductionDependencies } from './package-assets';

test('staging builds visor from this source tree straight into the app', async () => {
  const source = await mkdtemp(join(tmpdir(), 'pi-bundled-clis-'));
  const output = join(source, 'stage');

  try {
    await bundleManagedClis(source, output, { HOME: '/home' }, async (root, outfile, env) => {
      expect(root).toBe(source);
      expect(outfile).toBe(join(output, 'bin', 'visor'));
      expect(env).toEqual({ HOME: '/home' });
      await writeFile(outfile, 'built visor');
    });

    const path = join(output, 'bin', 'visor');

    expect((await stat(path)).mode & 0o777).toBe(0o755);

    await copyProductionDependencies(join(import.meta.dir, '../../..'), output, [
      '@devcontainers/cli',
    ]);
    expect(
      await realpath(
        createRequire(join(output, 'bin/visor')).resolve('@devcontainers/cli/devcontainer.js'),
      ),
    ).toBe(await realpath(join(output, 'node_modules/@devcontainers/cli/devcontainer.js')));
  } finally {
    await rm(source, { recursive: true, force: true });
  }
});
