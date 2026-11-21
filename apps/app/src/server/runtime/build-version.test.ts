import { afterEach, expect, test } from 'bun:test';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { builtFrom, checkoutCommit, FROM_SOURCE, UNRECORDED } from './build-version';

const roots: string[] = [];

afterEach(async () => {
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
});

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

test('the backend says which build it runs, from source when there is no app around it', async () => {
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
  expect(await builtFrom(await resources())).toBe(FROM_SOURCE);
  expect(await builtFrom(await resources({ mainProcess: 'bun' }))).toBe(UNRECORDED);
  expect(
    await builtFrom(await resources({ visorBuild: { version: '0.1.0', commit: '$(evil)' } })),
  ).toBe(UNRECORDED);
});

test("a checkout's commit is its short HEAD, and a folder outside git has none", async () => {
  expect(await checkoutCommit(import.meta.dir)).toMatch(/^[0-9a-f]{9}$/);
  expect(await checkoutCommit(tmpdir())).toBeUndefined();
});
