import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { existsSync } from 'node:fs';
import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  branchExists,
  createBranch,
  createWorktree,
  listWorktrees,
  removeWorktree,
  validateWorktreeName,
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

describe('validateWorktreeName', () => {
  it.each([
    ['', 'Worktree name cannot be empty'],
    ['foo/bar', "Worktree name cannot contain '/'"],
    ['bad..name', 'Invalid git branch name: bad..name'],
    ['my-feature', null],
    ['feature-1.0', null],
  ])('reads %j as %j', async (name, error) => {
    expect(await validateWorktreeName(name)).toBe(error);
  });
});

it('creates worktrees on a new branch from a base or on a branch that exists, and lists only those', async () => {
  expect(await createWorktree(repo, join(trees, 'fresh'), 'fresh', 'main')).toEqual({
    ok: true,
    data: undefined,
  });
  expect(await createBranch(repo, 'existing')).toEqual({ ok: true, data: undefined });
  expect(await createWorktree(repo, join(trees, 'existing'), 'existing')).toEqual({
    ok: true,
    data: undefined,
  });
  await git(repo, 'worktree', 'add', '-q', '--detach', join(trees, 'loose'));

  expect(existsSync(join(trees, 'fresh', 'README.md'))).toBe(true);
  expect(await listWorktrees(repo, trees)).toEqual([
    { name: 'existing', path: join(trees, 'existing'), branch: 'existing' },
    { name: 'fresh', path: join(trees, 'fresh'), branch: 'fresh' },
    { name: 'loose', path: join(trees, 'loose'), branch: '(detached)' },
  ]);
  expect(await listWorktrees(root, trees)).toEqual([]);
});

it("passes on git's reason when a branch or worktree can't be created", async () => {
  expect(await createBranch(repo, 'taken', 'main')).toEqual({ ok: true, data: undefined });
  expect(await branchExists(repo, 'taken')).toBe(true);

  const branch = await createBranch(repo, 'taken');
  const worktree = await createWorktree(repo, join(trees, 'taken'), 'taken', 'main');

  expect(!branch.ok && branch.error).toContain('already exists');
  expect(!worktree.ok && worktree.error).toContain('already exists');
});

it('removes a worktree with changes only when forced', async () => {
  const target = join(trees, 'dirty');

  await createWorktree(repo, target, 'dirty', 'main');
  await writeFile(join(target, 'README.md'), 'edited\n');

  const refused = await removeWorktree(repo, target);

  expect(refused.ok).toBe(false);
  expect(existsSync(target)).toBe(true);
  expect(await removeWorktree(repo, target, true)).toEqual({ ok: true, data: undefined });
  expect(await listWorktrees(repo, trees)).toEqual([]);
});
