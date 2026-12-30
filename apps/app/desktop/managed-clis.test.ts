import { expect, test } from 'bun:test';
import { mkdir, realpath, stat, symlink, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { bundleLayout, desktopPlatform } from '@visor/shared/build/desktop-runtime';
import { temporaryDirectories } from '@visor/testing/temporary/temporary.fixture';

import { bundleManagedClis } from './managed-clis';

const temporary = temporaryDirectories('visor-managed-clis-');

const echoBundle = async (_: string, outdir: string) => {
  await mkdir(outdir);
  await writeFile(join(outdir, 'visor.js'), 'console.log(JSON.stringify(Bun.argv.slice(2)))');
};

test('staging bundles visor from this source tree straight into the app', async () => {
  const source = await temporary();
  const output = join(source, 'stage');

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
});

test("the app's visor runs on the app's Bun, through a link and with no PATH", async () => {
  const root = await realpath(await temporary());
  const layout = bundleLayout(desktopPlatform());
  const app = join(root, layout.app);
  const linked = join(root, 'home/.local/bin/visor');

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
});
