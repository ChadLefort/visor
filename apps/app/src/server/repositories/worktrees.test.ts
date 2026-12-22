import { afterEach, expect, test } from 'bun:test';
import { mkdtemp, realpath, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { listWorktrees, projectWorktrees, removeWorktree } from './worktrees';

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

const projectsDirectory = async () => {
  const directory = await realpath(await mkdtemp(join(tmpdir(), 'visor-worktrees-')));
  const repository = join(directory, 'bookshop');
  const worktrees = join(directory, '.worktrees');

  roots.push(directory);
  git(directory, 'init', '-q', '-b', 'main', 'bookshop');
  await writeFile(join(repository, 'base.txt'), 'base\n');
  git(repository, 'add', 'base.txt');
  git(repository, 'commit', '-q', '-m', 'base');
  git(repository, 'worktree', 'add', '-q', '-b', 'PROJ-5334-settings-update', join(worktrees, 'a'));
  git(repository, 'worktree', 'add', '-q', '-b', 'spike', join(worktrees, 'b'));
  git(repository, 'worktree', 'add', '-q', '--detach', join(worktrees, 'c'));

  const hourAgo = new Date(Date.now() - 3_600_000);

  for (const file of ['index', 'HEAD']) {
    await utimes(join(repository, '.git', 'worktrees', 'a', file), hourAgo, hourAgo);
  }

  return { folder: directory, repository, worktrees };
};

test("lists a repository's branch worktrees, newest first, with the ticket each branch names", async () => {
  const { repository, worktrees } = await projectsDirectory();

  const listed = await listWorktrees(repository, {
    ticketOf: async (branch) => /^PROJ-\d+/.exec(branch)?.[0],
  });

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

test('the checkout itself counts as a worktree only in the VM made for it', async () => {
  const { repository } = await projectsDirectory();

  const offered = async (vmFolder: string) =>
    (await listWorktrees(repository, { vmFolder })).map(({ branch }) => branch);

  expect(await offered(repository)).toContain('main');
  expect(await offered('/elsewhere')).not.toContain('main');
});

test('a directory that is no repository has no worktrees, and a missing one is left out', async () => {
  const { folder: directory, repository, worktrees } = await projectsDirectory();

  await rm(join(worktrees, 'b'), { recursive: true });

  expect(await listWorktrees(join(directory, 'missing'))).toEqual([]);
  expect((await listWorktrees(repository)).map(({ branch }) => branch)).toEqual([
    'PROJ-5334-settings-update',
  ]);
  expect(await projectWorktrees([repository, join(directory, 'missing')])).toEqual([
    join(worktrees, 'a'),
  ]);
});

test.if(process.platform === 'darwin')(
  'leaves a worktree devvm has locked whole, and removes it once unlocked',
  async () => {
    const { repository, worktrees } = await projectsDirectory();
    const lock = join(repository, '.git', 'worktrees', 'a', 'commondir');

    Bun.spawnSync(['chflags', 'uchg', lock]);

    const refused = await removeWorktree(repository, join(worktrees, 'a')).catch(String);

    Bun.spawnSync(['chflags', 'nouchg', lock]);

    expect(refused).toContain('devvm git-protect off');
    expect(await Bun.file(join(worktrees, 'a', 'base.txt')).text()).toBe('base\n');

    await removeWorktree(repository, join(worktrees, 'a'));

    expect((await listWorktrees(repository)).map(({ branch }) => branch)).toEqual(['spike']);
  },
);
