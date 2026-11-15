import { afterEach, expect, test } from 'bun:test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { readKeepEnvironment, writeKeepEnvironment } from './environment-setting';

const roots: string[] = [];

afterEach(async () => {
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
});

const profile = async () => {
  const root = await mkdtemp(join(tmpdir(), 'visor-environment-setting-'));

  roots.push(root);

  return root;
};

test('starting from the last environment is on until the owner turns it off', async () => {
  const root = await profile();

  expect(await readKeepEnvironment(root)).toBe(true);
  await writeKeepEnvironment(root, false);
  expect(await readKeepEnvironment(root)).toBe(false);
  await writeKeepEnvironment(root, true);
  expect(await readKeepEnvironment(root)).toBe(true);
});

// Turning it off is what writes the file, so one that's damaged doesn't turn it back on.
test("a file that's there but can't be read counts as off", async () => {
  const root = await profile();

  for (const text of ['not json', '{"keep":"no"}', '[]']) {
    await writeFile(join(root, 'desktop-environment.json'), text);
    expect(await readKeepEnvironment(root)).toBe(false);
  }
});
