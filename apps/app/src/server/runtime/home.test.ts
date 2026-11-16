import { afterEach, expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { folderOrHome } from './home';

const roots: string[] = [];

const folder = async () => {
  const root = await mkdtemp(join(tmpdir(), 'visor-home-'));

  roots.push(root);

  return root;
};

afterEach(async () => {
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
});

test('a shell starts in its folder while it exists, and at home once it is removed', async () => {
  const home = await folder();
  const worktree = await folder();

  expect(await folderOrHome(worktree, home)).toBe(worktree);

  await rm(worktree, { recursive: true });

  expect(await folderOrHome(worktree, home)).toBe(home);
});

test('a shell with no folder, or a file in place of one, starts at home', async () => {
  const home = await folder();
  const file = join(await folder(), 'notes.txt');

  await Bun.write(file, 'not a folder');

  expect(await folderOrHome(undefined, home)).toBe(home);
  expect(await folderOrHome(file, home)).toBe(home);
});
