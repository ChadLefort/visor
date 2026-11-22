import { afterEach, expect, test } from 'bun:test';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { builtFrom } from './build-version';

const roots: string[] = [];

afterEach(async () => {
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
});

const git = (folder: string, ...args: string[]) =>
  Bun.spawnSync(
    [
      'git',
      '-C',
      folder,
      '-c',
      'user.name=Visor',
      '-c',
      'user.email=visor@example.com',
      '-c',
      'commit.gpgsign=false',
      ...args,
    ],
    {
      stdout: 'pipe',
      stderr: 'ignore',
      // The owner's own git config and hooks stay out of it.
      env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' },
    },
  )
    .stdout.toString()
    .trim();

// The app's resources, with Electrobun's build.json beside them as the app lays it out.
const resources = async (build?: unknown) => {
  const root = await mkdtemp(join(tmpdir(), 'visor-build-version-'));
  const app = join(root, 'Resources/app');

  roots.push(root);
  await mkdir(app, { recursive: true });

  if (build !== undefined)
    await Bun.write(join(root, 'Resources/build.json'), JSON.stringify(build));

  return app;
};

test('the backend says which build it runs, as the app around it records it', async () => {
  expect(
    await builtFrom(
      await resources({
        mainProcess: 'bun',
        visorBuild: { version: '0.1.0', commit: 'abc123def-dirty' },
      }),
    ),
  ).toBe('0.1.0 (abc123def-dirty)');
  expect(
    await builtFrom(await resources({ visorBuild: { version: '0.1.0', commit: 'no-commit' } })),
  ).toBe('0.1.0 (no-commit)');
  expect(await builtFrom(await resources({ mainProcess: 'bun' }))).toBe('unrecorded');
  expect(
    await builtFrom(await resources({ visorBuild: { version: '0.1.0', commit: '$(evil)' } })),
  ).toBe('unrecorded');
});

test("run from a checkout, its short HEAD names the build, and outside git it's from source", async () => {
  const app = await resources();

  expect(await builtFrom(app)).toBe('from source');

  git(app, 'init', '-q');
  git(app, 'commit', '-q', '--allow-empty', '-m', 'start');

  expect(await builtFrom(app)).toBe(git(app, 'rev-parse', '--short=9', 'HEAD'));
});
