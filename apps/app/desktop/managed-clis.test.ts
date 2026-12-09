import { expect, test } from 'bun:test';
import { mkdir, mkdtemp, realpath, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { bundleLayout, desktopPlatform } from '@visor/shared/build/desktop-runtime';

import { bundleManagedClis } from './managed-clis';
import { copyProductionDependencies } from './production-dependencies';

const echoBundle = async (_: string, outdir: string) => {
  await mkdir(outdir);
  await writeFile(join(outdir, 'visor.js'), 'console.log(JSON.stringify(Bun.argv.slice(2)))');
};

test('staging bundles visor from this source tree straight into the app', async () => {
  const source = await mkdtemp(join(tmpdir(), 'pi-bundled-clis-'));
  const output = join(source, 'stage');

  try {
    await bundleManagedClis(
      source,
      output,
      { HOME: '/home' },
      desktopPlatform(),
      async (root, outdir, env) => {
        expect(root).toBe(source);
        expect(outdir).toBe(join(output, 'visor-cli'));
        expect(env).toEqual({ HOME: '/home' });
        await echoBundle(root, outdir);
      },
    );

    expect((await stat(join(output, 'bin', 'visor'))).mode & 0o777).toBe(0o755);

    await copyProductionDependencies(join(import.meta.dir, '../../..'), output, [
      '@devcontainers/cli',
    ]);
    expect(
      await realpath(
        createRequire(join(output, 'visor-cli/visor.js')).resolve(
          '@devcontainers/cli/devcontainer.js',
        ),
      ),
    ).toBe(await realpath(join(output, 'node_modules/@devcontainers/cli/devcontainer.js')));
  } finally {
    await rm(source, { recursive: true, force: true });
  }
});

test("the app's visor runs on the app's Bun, through a link and with no PATH", async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'pi-visor-launcher-')));
  const layout = bundleLayout(desktopPlatform());
  const app = join(root, layout.app);
  const linked = join(root, 'home/.local/bin/visor');

  try {
    await mkdir(dirname(join(root, layout.bun)), { recursive: true });
    await symlink(process.execPath, join(root, layout.bun));
    await bundleManagedClis(root, app, {}, desktopPlatform(), echoBundle);
    await mkdir(dirname(linked), { recursive: true });
    await symlink(join(app, 'bin/visor'), linked);

    const child = Bun.spawn([linked, 'status', 'two words'], {
      cwd: root,
      env: {},
      stdout: 'pipe',
      stderr: 'pipe',
    });

    const [stdout, stderr, exitCode] = await Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
      child.exited,
    ]);

    expect(stderr).toBe('');
    expect(exitCode).toBe(0);
    expect(JSON.parse(stdout)).toEqual(['status', 'two words']);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
