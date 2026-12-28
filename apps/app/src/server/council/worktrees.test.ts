import { afterEach, expect, test } from 'bun:test';
import { exists, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  applyPatch,
  createWorkerWorktree,
  installDependencies,
  measureWorker,
  removeRunWorktrees,
  workerPath,
} from './worktrees';

Object.assign(process.env, {
  GIT_AUTHOR_NAME: 'Owner',
  GIT_AUTHOR_EMAIL: 'owner@example.com',
  GIT_COMMITTER_NAME: 'Owner',
  GIT_COMMITTER_EMAIL: 'owner@example.com',
});

const cleanup: string[] = [];

afterEach(async () => {
  for (const directory of cleanup.splice(0)) await rm(directory, { recursive: true, force: true });
});

const git = (cwd: string, ...args: string[]) => {
  const result = Bun.spawnSync([
    'git',
    '-C',
    cwd,
    '-c',
    'user.name=Test',
    '-c',
    'user.email=test@localhost',
    '-c',
    'commit.gpgsign=false',
    ...args,
  ]);

  if (result.exitCode) throw new Error(result.stderr.toString());

  return result.stdout.toString().trim();
};

const fixtureRepo = async () => {
  const root = await mkdtemp(join(tmpdir(), 'visor-council-worktrees-'));
  const repo = join(root, 'repo');

  cleanup.push(root);
  git(root, 'init', '--quiet', repo);
  await writeFile(join(repo, 'a.txt'), 'one\n');
  await writeFile(join(repo, '.gitignore'), '.env\n');
  git(repo, 'add', '-A');
  git(repo, 'commit', '--quiet', '-m', 'first');
  await writeFile(join(repo, 'a.txt'), 'one\ntwo\n');
  await writeFile(join(repo, 'untracked.txt'), 'new\n');
  await mkdir(join(repo, 'new-dir'));
  await writeFile(join(repo, 'new-dir', 'file.txt'), 'nested\n');
  await writeFile(join(repo, '.env'), 'SECRET=1\n');

  return { root, repo };
};

const makeWorker = async (root: string, repo: string, number: number, inVm = false) => {
  const path = workerPath(join(root, 'repo.worktrees'), repo, 'stage-0123abcdef', number);

  const base = await createWorkerWorktree({
    primary: repo,
    path,
    setupFrom: repo,
    setupFiles: ['.env', '../outside'],
    scratch: join(root, 'patches'),
    passes: join(root, 'passes'),
    inVm,
  });

  return { path, base };
};

test("the project's hooks run in a worker's worktree unless a VM shares it", async () => {
  const { root, repo } = await fixtureRepo();
  const ran = join(root, 'ran');

  await writeFile(join(repo, '.git/hooks/pre-commit'), `#!/bin/sh\ntouch '${ran}'\n`, {
    mode: 0o755,
  });

  const shared = await makeWorker(root, repo, 1, true);

  git(shared.path, 'commit', '--allow-empty', '--quiet', '-m', 'second');
  expect(await exists(ran)).toBe(false);

  const own = await makeWorker(root, repo, 2);

  git(own.path, 'commit', '--allow-empty', '--quiet', '-m', 'second');
  expect(await exists(ran)).toBe(true);
});

test("a worker's worktree copies HEAD and the primary's uncommitted and untracked work", async () => {
  const { root, repo } = await fixtureRepo();
  const { path, base } = await makeWorker(root, repo, 1);

  expect(path).toBe(join(root, 'repo.worktrees', 'repo-council-abcdef-1'));
  expect(await readFile(join(path, 'a.txt'), 'utf8')).toBe('one\ntwo\n');
  expect(await readFile(join(path, 'untracked.txt'), 'utf8')).toBe('new\n');
  expect(await readFile(join(path, 'new-dir', 'file.txt'), 'utf8')).toBe('nested\n');
  expect(await readFile(join(path, '.env'), 'utf8')).toBe('SECRET=1\n');
  expect(git(path, 'rev-parse', 'HEAD')).toBe(base);
  expect(git(path, 'rev-parse', 'HEAD^')).toBe(git(repo, 'rev-parse', 'HEAD'));
  expect(git(path, 'status', '--porcelain')).toBe('');
  expect(git(repo, 'status', '--porcelain')).toContain('?? untracked.txt');
  expect(await installDependencies(path)).toBe(true);
});

test("a worker's changes are measured from its base and land uncommitted on the primary", async () => {
  const { root, repo } = await fixtureRepo();
  const { path, base } = await makeWorker(root, repo, 1);
  const patch = join(root, 'patches', 'worker-1.patch');

  await writeFile(join(path, 'a.txt'), 'one\ntwo\nthree\n');
  await writeFile(join(path, 'b.txt'), 'b\n');

  expect(await measureWorker(path, base, patch)).toEqual({ added: 2, removed: 0, files: 2 });
  expect(await applyPatch(repo, patch)).toBeUndefined();
  expect(await applyPatch(repo, patch)).toBeUndefined();
  expect(await readFile(join(repo, 'a.txt'), 'utf8')).toBe('one\ntwo\nthree\n');
  expect(await readFile(join(repo, 'b.txt'), 'utf8')).toBe('b\n');
  expect(git(repo, 'diff', '--cached', '--name-only')).toBe('');
});

test('a worker that changed nothing measures zero, and a patch that conflicts changes nothing', async () => {
  const { root, repo } = await fixtureRepo();
  const { path, base } = await makeWorker(root, repo, 2);
  const empty = join(root, 'patches', 'empty.patch');

  expect(await measureWorker(path, base, empty)).toEqual({ added: 0, removed: 0, files: 0 });

  const patch = join(root, 'patches', 'worker-2.patch');

  await writeFile(join(path, 'a.txt'), 'ONE\ntwo\n');
  await measureWorker(path, base, patch);
  await writeFile(join(repo, 'a.txt'), 'uno\ntwo\n');

  expect(await applyPatch(repo, patch)).toBe('patch failed: a.txt:1');
  expect(await readFile(join(repo, 'a.txt'), 'utf8')).toBe('uno\ntwo\n');
});

test("removing a run's worktrees leaves the primary's own", async () => {
  const { root, repo } = await fixtureRepo();
  const { path } = await makeWorker(root, repo, 1);
  const patches = join(root, 'patches');

  await removeRunWorktrees({
    primary: repo,
    patches,
    members: [{ worktree: path }, { worktree: repo }, {}],
  });

  expect(await Bun.file(join(path, 'a.txt')).exists()).toBe(false);
  expect(await Bun.file(join(repo, 'a.txt')).exists()).toBe(true);
  expect(git(repo, 'worktree', 'list', '--porcelain')).not.toContain('repo-council');
  await removeRunWorktrees({ primary: repo, patches, members: [{ worktree: path }] });
});
