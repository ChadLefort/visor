import { afterEach, beforeEach, expect, it } from 'bun:test';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  executeWorktreeCreate,
  listRefs,
  listWorktrees,
  removeWorktree,
} from '@visor/cli-shared/features/worktrees/git';
import { execa } from 'execa';

let root: string;
let repo: string;
let trees: string;

const git = (cwd: string, ...args: string[]) => execa('git', args, { cwd });

beforeEach(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), 'visor-worktrees-')));
  repo = join(root, 'repo');
  trees = join(root, 'trees');
  await execa('git', ['init', '-q', '-b', 'main', repo]);
  await writeFile(join(repo, 'README.md'), 'hi\n');
  await git(repo, 'add', '.');
  await git(repo, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'init');
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

const create = (name: string, worktreesRoot = trees) =>
  executeWorktreeCreate({ repo, worktreesRoot, name, selectedRef: 'main', scope: 'local' });

const branches = () => listRefs(repo, 'local');

it.each([
  ['', 'Worktree name cannot be empty'],
  ['foo/bar', "Worktree name cannot contain '/'"],
  ['bad..name', 'Invalid git branch name: bad..name'],
])('refuses the name %j with %j and creates nothing', async (name, error) => {
  expect(await create(name)).toEqual({ success: false, error });
  expect(await branches()).toEqual(['main']);
});

it('creates worktrees on a new branch from a base or on a branch that exists, and lists only those', async () => {
  expect(await create('fresh')).toEqual({
    success: true,
    targetPath: join(trees, 'fresh'),
    host: 'fresh',
  });
  await git(repo, 'branch', 'feature-1.0');
  expect(await create('feature-1.0')).toEqual({
    success: true,
    targetPath: join(trees, 'feature-1.0'),
    host: 'feature-1-0',
  });
  await git(repo, 'worktree', 'add', '-q', '--detach', join(trees, 'loose'));

  expect(existsSync(join(trees, 'fresh', 'README.md'))).toBe(true);
  expect(await listWorktrees(repo, trees)).toEqual([
    { name: 'feature-1.0', path: join(trees, 'feature-1.0'), branch: 'feature-1.0' },
    { name: 'fresh', path: join(trees, 'fresh'), branch: 'fresh' },
    { name: 'loose', path: join(trees, 'loose'), branch: '(detached)' },
  ]);
  expect(await listWorktrees(root, trees)).toEqual([]);
});

it.each([
  ['vm', false],
  ['host', true],
] as const)(
  "a worktree for the %s runs the repository's checkout hook: %p",
  async (runtime, runs) => {
    const ran = join(root, 'hook-ran');
    const hook = join(repo, '.git', 'hooks', 'post-checkout');

    await mkdir(join(repo, '.git', 'hooks'), { recursive: true });
    await writeFile(hook, `#!/bin/sh\ntouch '${ran}'\n`, { mode: 0o755 });

    const made = await executeWorktreeCreate({
      repo,
      worktreesRoot: trees,
      name: 'hooked',
      selectedRef: 'main',
      scope: 'local',
      runtime,
    });

    expect(made.success).toBe(true);
    expect(existsSync(ran)).toBe(runs);
  },
);

it("passes on git's reason when a worktree can't be created", async () => {
  expect((await create('taken')).success).toBe(true);

  const again = await create('taken', join(root, 'other-trees'));

  expect(again.success).toBe(false);
  expect(again.error).toContain("'taken' is already");
});

it('reports a base git cannot find, and creates nothing', async () => {
  expect(
    await executeWorktreeCreate({
      repo,
      worktreesRoot: trees,
      name: 'stray',
      selectedRef: 'missing-base',
      scope: 'local',
    }),
  ).toEqual({ success: false, error: 'Could not resolve ref: missing-base' });
  expect(await branches()).toEqual(['main']);
});

it('removes a worktree with changes only when forced', async () => {
  const target = join(trees, 'dirty');

  await create('dirty');
  await writeFile(join(target, 'README.md'), 'edited\n');

  const refused = await removeWorktree(repo, target);

  expect(refused.ok).toBe(false);
  expect(existsSync(target)).toBe(true);
  expect(await removeWorktree(repo, target, true)).toEqual({ ok: true, data: undefined });
  expect(await listWorktrees(repo, trees)).toEqual([]);
});

it.if(process.platform === 'darwin')(
  'leaves a worktree devvm has locked whole, and removes it once unlocked',
  async () => {
    const target = join(trees, 'locked');
    const lock = join(repo, '.git', 'worktrees', 'locked', 'commondir');

    await create('locked');
    await execa('chflags', ['uchg', lock]);

    const refused = await removeWorktree(repo, target, true).finally(() =>
      execa('chflags', ['nouchg', lock]),
    );

    expect(!refused.ok && refused.error).toContain('devvm git-protect off');
    expect(existsSync(join(target, 'README.md'))).toBe(true);
    expect(await removeWorktree(repo, target)).toEqual({ ok: true, data: undefined });
  },
);
