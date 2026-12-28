import { afterEach, expect, it } from 'bun:test';
import { mkdir, rm } from 'node:fs/promises';
import { join } from 'node:path';

import { commitIn, gitAt, makeRepo, removeRepos, writeIn } from '~/server/git/repo.fixture';

import { unsavedWork } from './unsaved';

afterEach(removeRepos);

const nothing = { main: false, changed: 0, loose: false };

it('finds changes and loose commits in every worktree, inside a repository and beside it', async () => {
  const { root, path: repo } = await makeRepo({ 'a.ts': '1\n' });

  const add = (path: string, ...args: string[]) => {
    gitAt(repo, 'worktree', 'add', '-q', ...args, path);

    return path;
  };

  const inside = add(join(repo, '.worktrees', 'fix'), '-b', 'fix');
  const beside = add(join(root, 'beside'), '--detach');
  const clean = add(join(root, 'clean'), '--detach');
  const held = add(join(root, 'held'), '--detach');
  const gone = add(join(root, 'gone'), '--detach');

  await Bun.write(join(repo, '.git', 'info', 'exclude'), '.worktrees/\n');
  await writeIn(inside, 'a.ts', '2\n');
  await writeIn(inside, 'new.ts', '1\n');
  await writeIn(beside, 'b.ts', '1\n');
  await commitIn(held, 'Held', { 'c.ts': '1\n' });
  gitAt(held, 'branch', 'keeps-it');
  await rm(gone, { recursive: true });

  expect(await unsavedWork(repo, [clean, gone])).toEqual([
    { ...nothing, path: beside, changed: 1 },
    { ...nothing, path: inside, changed: 2 },
  ]);

  await commitIn(beside, 'Loose', { 'b.ts': '1\n' });
  gitAt(beside, 'tag', 'only-a-tag');

  expect(await unsavedWork(repo, [])).toEqual([
    { ...nothing, path: beside, loose: true },
    { ...nothing, path: inside, changed: 2 },
  ]);
});

it('looks in each repository of a folder, and in directories that are in none of them', async () => {
  const [one, other] = [await makeRepo(), await makeRepo()];

  await writeIn(one.path, 'notes.md', '1');
  await writeIn(other.path, 'notes.md', '1');

  expect(await unsavedWork(one.root, [other.path])).toEqual([
    { ...nothing, path: one.path, main: true, changed: 1 },
    { ...nothing, path: other.path, changed: 1 },
  ]);
});

it('fails rather than finding nothing when Git can’t read a repository', async () => {
  const { root, path } = await makeRepo();

  await rm(join(path, '.git', 'HEAD'));
  await expect(unsavedWork(path, [])).rejects.toThrow('Git could not answer');

  await rm(path, { recursive: true });
  await mkdir(path);
  await expect(unsavedWork(root, [])).rejects.toThrow('no Git repository');
});

it('takes a directory inside a checkout for that checkout, and skips one outside Git', async () => {
  const { root, path } = await makeRepo({ 'packages/api/a.ts': '1\n' });
  const plain = join(root, 'plain');

  await mkdir(plain);
  await writeIn(path, 'packages/api/a.ts', '2\n');

  expect(await unsavedWork(path, [join(path, 'packages/api'), plain])).toEqual([
    { ...nothing, path, main: true, changed: 1 },
  ]);
});
