import { afterEach, expect, test } from 'bun:test';
import { mkdtemp, realpath, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { listWorktrees, projectWorktrees } from './worktrees';

const roots: string[] = [];

afterEach(async () => {
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
});

const git = (cwd: string, ...args: string[]) => {
  const run = Bun.spawnSync(
    ['git', '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.com', ...args],
    { cwd },
  );

  if (run.exitCode !== 0) throw new Error(run.stderr.toString());
};

// A folder holding one repository with a ticket's worktree, a plain one and a detached one.
const projectsFolder = async () => {
  const folder = await realpath(await mkdtemp(join(tmpdir(), 'visor-worktrees-')));
  const repository = join(folder, 'bookshop');
  const worktrees = join(folder, '.worktrees');

  roots.push(folder);
  git(folder, 'init', '-q', '-b', 'main', 'bookshop');
  await writeFile(join(repository, 'base.txt'), 'base\n');
  git(repository, 'add', 'base.txt');
  git(repository, 'commit', '-q', '-m', 'base');
  git(repository, 'worktree', 'add', '-q', '-b', 'PROJ-5334-settings-update', join(worktrees, 'a'));
  git(repository, 'worktree', 'add', '-q', '-b', 'spike', join(worktrees, 'b'));
  git(repository, 'worktree', 'add', '-q', '--detach', join(worktrees, 'c'));

  // The ticket's worktree was used an hour ago, the spike just now.
  const hourAgo = new Date(Date.now() - 3_600_000);

  for (const file of ['index', 'HEAD'])
    await utimes(join(repository, '.git', 'worktrees', 'a', file), hourAgo, hourAgo);

  return { folder, repository, worktrees };
};

test("lists a repository's branch worktrees, newest first, with the ticket each branch names", async () => {
  const { repository, worktrees } = await projectsFolder();
  const listed = await listWorktrees(repository, async (branch) => /^PROJ-\d+/.exec(branch)?.[0]);

  expect(listed.map(({ usedAt, ...rest }) => ({ ...rest, used: Boolean(usedAt) }))).toEqual([
    { path: join(worktrees, 'b'), branch: 'spike', used: true },
    {
      path: join(worktrees, 'a'),
      branch: 'PROJ-5334-settings-update',
      ticket: 'PROJ-5334',
      used: true,
    },
  ]);
  expect(Date.parse(listed[1]?.usedAt ?? '')).toBeLessThan(Date.now() - 3_000_000);
});

test('a folder that is no repository has no worktrees, and a missing one is left out', async () => {
  const { folder, repository, worktrees } = await projectsFolder();

  await rm(join(worktrees, 'b'), { recursive: true });

  expect(await listWorktrees(join(folder, 'missing'))).toEqual([]);
  expect((await listWorktrees(repository)).map(({ branch }) => branch)).toEqual([
    'PROJ-5334-settings-update',
  ]);
  expect(await projectWorktrees([repository, join(folder, 'missing')])).toEqual([
    join(worktrees, 'a'),
  ]);
});
