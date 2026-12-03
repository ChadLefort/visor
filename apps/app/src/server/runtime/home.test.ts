import { afterEach, expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { directoryOrHome } from './home';

const roots: string[] = [];

const directory = async () => {
  const root = await mkdtemp(join(tmpdir(), 'visor-home-'));

  roots.push(root);

  return root;
};

afterEach(async () => {
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
});

test('a shell starts in its directory while it exists, and at home once it is removed', async () => {
  const home = await directory();
  const worktree = await directory();

  expect(await directoryOrHome(worktree, home)).toBe(worktree);

  await rm(worktree, { recursive: true });

  expect(await directoryOrHome(worktree, home)).toBe(home);
});

test('a shell with no directory, or a file in place of one, starts at home', async () => {
  const home = await directory();
  const file = join(await directory(), 'notes.txt');

  await Bun.write(file, 'not a directory');

  expect(await directoryOrHome(undefined, home)).toBe(home);
  expect(await directoryOrHome(file, home)).toBe(home);
});
