import { afterEach, expect, test } from 'bun:test';
import { chmod, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { installPushHook, ownerPushPass } from './push-hook';

const directories: string[] = [];

afterEach(async () => {
  await Promise.all(
    directories.splice(0).map((path) => rm(path, { recursive: true, force: true })),
  );
});

const pushing = (cwd: string, env: Record<string, string>, ...args: string[]) => {
  const result = Bun.spawnSync(
    ['git', '-c', 'user.name=Test', '-c', 'user.email=test@example.com', ...args],
    { cwd, env: { ...process.env, ...env }, stdout: 'pipe', stderr: 'pipe' },
  );

  return {
    ok: result.exitCode === 0,
    output: `${result.stdout.toString()}${result.stderr.toString()}`,
  };
};

const git = (cwd: string, ...args: string[]) => pushing(cwd, {}, ...args);

// A remote with main, a checkout of it with hooks of its own, and a worktree on a feature branch.
const setup = async () => {
  const parent = await mkdtemp(join(tmpdir(), 'visor-push-hook-'));
  const remote = join(parent, 'remote.git');
  const source = join(parent, 'source');
  const worktree = join(parent, 'PROJ-1-fix');
  const ran = join(parent, 'ran.txt');
  const passes = join(parent, 'passes');

  directories.push(parent);
  git(parent, 'init', '-q', '--bare', remote);
  git(parent, 'init', '-q', '-b', 'main', source);
  git(source, 'commit', '-q', '--allow-empty', '-m', 'init');
  git(source, 'remote', 'add', 'origin', remote);
  git(source, 'push', '-q', 'origin', 'main', 'main:develop');
  git(source, 'fetch', '-q', 'origin');
  git(source, 'symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/main');

  for (const hook of ['pre-commit', 'pre-push']) {
    const path = join(source, '.git', 'hooks', hook);

    await writeFile(
      path,
      `#!/bin/sh\necho "${hook} $(cat 2>/dev/null | wc -l | tr -d ' ')" >> "${ran}"\n`,
    );
    await chmod(path, 0o755);
  }

  git(source, 'worktree', 'add', '-q', '-b', 'PROJ-1-fix', worktree);

  return { remote, source, worktree, ran, passes };
};

test('a worktree never pushes the default branch, however the push is spelled', async () => {
  const { source, worktree, passes } = await setup();

  await installPushHook(worktree, passes);
  git(worktree, 'commit', '-q', '--allow-empty', '-m', 'fix');

  for (const spelling of [
    ['push', 'origin', 'HEAD:main'],
    ['push', 'origin', 'HEAD:refs/heads/master'],
    ['push', 'origin', '--delete', 'main'],
    ['-c', 'alias.p=push origin HEAD:main', 'p'],
  ]) {
    const push = git(worktree, ...spelling);

    expect([spelling, push.ok]).toEqual([spelling, false]);
    expect(push.output).toContain('Visor never pushes the default branch');
  }

  expect(git(worktree, 'push', '-q', 'origin', 'PROJ-1-fix').ok).toBe(true);
  expect(git(worktree, 'push', '-q', 'origin', 'HEAD:PROJ-1-other').ok).toBe(true);

  // The owner's own checkout keeps its hooks and pushes as before.
  expect(git(source, 'push', '-q', 'origin', 'main').ok).toBe(true);
});

test('a remote whose HEAD names another default branch keeps that one too', async () => {
  const { source, worktree, passes } = await setup();

  git(source, 'symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/develop');
  await installPushHook(worktree, passes);
  git(worktree, 'commit', '-q', '--allow-empty', '-m', 'fix');

  const push = git(worktree, 'push', 'origin', 'HEAD:develop');

  expect(push.ok).toBe(false);
  expect(push.output).toContain('(develop)');
});

test('the repository’s own hooks still run in the worktree, with what git handed them', async () => {
  const { worktree, ran, passes } = await setup();

  await installPushHook(worktree, passes);
  git(worktree, 'commit', '-q', '--allow-empty', '-m', 'fix');
  expect(git(worktree, 'push', '-q', 'origin', 'PROJ-1-fix').ok).toBe(true);

  // pre-push reads one line on stdin for the one ref it pushes.
  expect((await readFile(ran, 'utf8')).split('\n').map((line) => line.trim())).toEqual([
    'pre-commit 0',
    'pre-push 1',
    '',
  ]);
});

test('a hooks path the repository sets itself is the one passed on to', async () => {
  const { source, worktree, ran, passes } = await setup();
  const custom = join(source, 'custom-hooks');

  git(source, 'config', 'core.hooksPath', custom);
  await Bun.write(join(custom, 'pre-commit'), `#!/bin/sh\necho custom >> "${ran}"\n`);
  await chmod(join(custom, 'pre-commit'), 0o755);
  await installPushHook(worktree, passes);
  git(worktree, 'commit', '-q', '--allow-empty', '-m', 'fix');

  expect(await readFile(ran, 'utf8')).toBe('custom\n');
  expect(git(worktree, 'push', 'origin', 'HEAD:main').ok).toBe(false);
});

test("the owner's own push of the default branch goes through with a pass, once", async () => {
  const { worktree, passes } = await setup();

  await installPushHook(worktree, passes);
  git(worktree, 'commit', '-q', '--allow-empty', '-m', 'fix');

  const pass = await ownerPushPass(passes);

  expect(pushing(worktree, pass.env, 'push', '-q', 'origin', 'HEAD:main').ok).toBe(true);

  git(worktree, 'commit', '-q', '--allow-empty', '-m', 'again');

  const reused = pushing(worktree, pass.env, 'push', 'origin', 'HEAD:main');

  expect(reused.ok).toBe(false);
  expect(reused.output).toContain('Visor never pushes the default branch');
});

test('a push with a guessed or stale pass is still refused the default branch', async () => {
  const { worktree, passes } = await setup();

  await installPushHook(worktree, passes);
  git(worktree, 'commit', '-q', '--allow-empty', '-m', 'fix');

  const stale = await ownerPushPass(passes);
  const [name] = Object.values(stale.env);

  await writeFile(join(passes, name), String(Math.floor(Date.now() / 1000) - 1));

  for (const env of [
    { VISOR_OWNER_PUSH: 'a'.repeat(64) },
    { VISOR_OWNER_PUSH: '../../etc' },
    stale.env,
  ]) {
    const push = pushing(worktree, env, 'push', 'origin', 'HEAD:main');

    expect([env, push.ok]).toEqual([env, false]);
    expect(push.output).toContain('Visor never pushes the default branch');
  }
});
