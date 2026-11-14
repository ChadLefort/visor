import { expect, test } from 'bun:test';
import { mkdir, mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

test('packaged daemon documents arguments without starting a runtime or reading a profile', async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'visor-daemon-help-')));

  try {
    const resources = join(root, 'Visor.app/Contents/Resources/app');

    await mkdir(join(resources, 'server'), { recursive: true });

    const build = await Bun.build({
      entrypoints: [fileURLToPath(new URL('./daemon.ts', import.meta.url))],
      target: 'bun',
      outdir: join(resources, 'server'),
      naming: 'shared-backend.js',
    });

    expect(build.success).toBe(true);

    const child = Bun.spawn(
      [process.execPath, '--no-env-file', join(resources, 'server/shared-backend.js'), '--help'],
      { env: { HOME: root, PATH: '/usr/bin:/bin' }, stdout: 'pipe', stderr: 'pipe' },
    );

    const [out, error, code] = await Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
      child.exited,
    ]);

    expect(code).toBe(0);
    expect(error).toBe('');
    expect(out).toContain('Usage: shared-backend');
    expect(out).not.toContain('Usage: backend-cli');
    expect(await Bun.file(join(root, '.config/visor/state.sqlite')).exists()).toBe(false);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('a daemon that cannot bind reports why and exits non-zero once its runtime ends', async () => {
  const home = await realpath(await mkdtemp(join(tmpdir(), 'visor-daemon-bind-')));

  try {
    const child = Bun.spawn(
      [
        process.execPath,
        '--no-env-file',
        '--no-install',
        fileURLToPath(new URL('./daemon.fixture.ts', import.meta.url)),
      ],
      {
        env: { HOME: home, USERPROFILE: home, TMPDIR: home, PATH: '/usr/bin:/bin' },
        stdout: 'pipe',
        stderr: 'pipe',
      },
    );

    const [out, error, code] = await Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
      child.exited,
    ]);

    expect(code, out + error).toBe(1);
    expect(out + error).toContain('Visor backend could not start or close safely.');
    expect(out + error).toContain('fixture port in use');
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});
