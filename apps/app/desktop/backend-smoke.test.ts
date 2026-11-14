import { afterEach, expect, test } from 'bun:test';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { bundleLayout, DESKTOP_RUNTIME, desktopPlatform } from '@visor/shared/desktop-runtime';
import { eventually } from '@visor/testing/eventually.fixture';

const directories: string[] = [];

afterEach(async () => {
  for (const directory of directories.splice(0))
    await rm(directory, { recursive: true, force: true });
});

const alive = (pid: number) => {
  try {
    process.kill(pid, 0);

    return true;
  } catch {
    return false;
  }
};

// A backend that takes the connection and never answers, with its pid and scratch folder recorded.
const hungApp = async (root: string, marker: string) => {
  const layout = bundleLayout(desktopPlatform());
  const app = join(root, layout.bundle);
  const daemon = join(app, layout.app, DESKTOP_RUNTIME.daemon);

  await mkdir(join(app, layout.binaries), { recursive: true });
  await mkdir(join(daemon, '..'), { recursive: true });
  await symlink(process.execPath, join(app, layout.bun));
  await writeFile(
    daemon,
    `const args = process.argv.slice(2);
Bun.serve({ hostname: '127.0.0.1', port: Number(args[args.indexOf('--port') + 1]), fetch: () => new Promise(() => {}) });
await Bun.write(${JSON.stringify(marker)}, JSON.stringify({ pid: process.pid, scratch: process.env.TMPDIR }));`,
  );

  return app;
};

test('an installer interrupted mid-smoke-run stops the backend and removes its profile', async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'visor-smoke-test-')));

  directories.push(root);

  const marker = join(root, 'backend.json');
  const app = await hungApp(root, marker);

  const installer = Bun.spawn(
    [process.execPath, '--no-env-file', join(import.meta.dir, 'backend-smoke.fixture.ts'), app],
    { stdout: 'ignore', stderr: 'pipe' },
  );

  let backend: { pid: number; scratch: string } | undefined;

  try {
    await eventually(() => existsSync(marker), {
      interval: 50,
      message: 'The fixture backend never started.',
    });

    backend = await Bun.file(marker).json();

    if (!backend) throw new Error('The fixture backend wrote no record.');

    expect(alive(backend.pid)).toBe(true);
    expect(existsSync(backend.scratch)).toBe(true);

    installer.kill('SIGINT');

    expect(await installer.exited).toBe(130);
    expect(alive(backend.pid)).toBe(false);
    expect(existsSync(backend.scratch)).toBe(false);
  } finally {
    installer.kill('SIGKILL');

    // Whatever the outcome, no backend or profile is left behind.
    if (backend && alive(backend.pid)) process.kill(backend.pid, 'SIGKILL');

    if (backend) await rm(backend.scratch, { recursive: true, force: true });
  }
});
