import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test';
import { chmod, cp, mkdtemp, open, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { PUSH_HOOKS } from '@visor/shared/git/project-hooks.node';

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

let template = '';

// oxlint-disable-next-line visor/comments -- Git links worktrees by absolute path
// A remote with main, a checkout of it, and a worktree on a feature branch. Git links a worktree by
// absolute paths unless told otherwise, so relative ones let each test copy this instead of running git.
beforeAll(async () => {
  template = await mkdtemp(join(tmpdir(), 'visor-push-hook-template-'));

  const source = join(template, 'source');

  git(template, 'init', '-q', '--bare', 'remote.git');
  git(template, 'init', '-q', '-b', 'main', source);
  git(source, 'commit', '-q', '--allow-empty', '-m', 'init');
  git(source, 'remote', 'add', 'origin', '../remote.git');
  git(source, 'push', '-q', 'origin', 'main', 'main:develop');
  git(source, 'fetch', '-q', 'origin');
  git(source, 'symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/main');
  git(source, 'worktree', 'add', '-q', '--relative-paths', '-b', 'PROJ-1-fix', '../PROJ-1-fix');
});

afterAll(() => rm(template, { recursive: true, force: true }));

const setup = async () => {
  const parent = await mkdtemp(join(tmpdir(), 'visor-push-hook-'));
  const source = join(parent, 'source');
  const worktree = join(parent, 'PROJ-1-fix');
  const ran = join(parent, 'ran.txt');
  const passes = join(parent, 'passes');

  directories.push(parent);
  await cp(template, parent, { recursive: true });

  for (const hook of ['pre-commit', 'pre-push']) {
    const path = join(source, '.git', 'hooks', hook);

    await writeFile(
      path,
      `#!/bin/sh\necho "${hook} $(cat 2>/dev/null | wc -l | tr -d ' ')" >> "${ran}"\n`,
    );
    await chmod(path, 0o755);
  }

  return { source, worktree, ran, passes };
};

// oxlint-disable-next-line visor/comments -- Git's pre-push stdin format
// Git resolves however a push was spelled into one stdin line per ref before pre-push runs.
const prePush = ({ passes, worktree }: { passes: string; worktree: string }, lines: string[]) => {
  const hook = join(passes, '..', PUSH_HOOKS, 'passing', 'pre-push');

  const result = Bun.spawnSync([hook, 'origin', '../remote.git'], {
    cwd: worktree,
    stdin: new TextEncoder().encode(`${lines.join('\n')}\n`),
    stdout: 'pipe',
    stderr: 'pipe',
  });

  return { ok: result.exitCode === 0, output: result.stderr.toString() };
};

const ZERO = '0'.repeat(40);

test('a worktree never pushes the default branch, whichever ref git says it lands on', async () => {
  const repository = await setup();
  const { source, worktree, passes } = repository;

  await installPushHook(worktree, { passes, inVm: false });
  git(worktree, 'commit', '-q', '--allow-empty', '-m', 'fix');

  const push = git(worktree, 'push', 'origin', 'HEAD:main');

  expect(push.ok).toBe(false);
  expect(push.output).toContain('Visor never pushes the default branch');

  for (const line of [
    `refs/heads/PROJ-1-fix ${'a'.repeat(40)} refs/heads/master ${ZERO}`,
    `(delete) ${ZERO} refs/heads/main ${'b'.repeat(40)}`,
  ]) {
    const refused = prePush(repository, [
      `refs/heads/PROJ-1-fix ${'a'.repeat(40)} refs/heads/other ${ZERO}`,
      line,
    ]);

    expect([line, refused.ok]).toEqual([line, false]);
    expect(refused.output).toContain('Visor never pushes the default branch');
  }

  expect(git(worktree, 'push', '-q', 'origin', 'PROJ-1-fix').ok).toBe(true);
  expect(git(worktree, 'push', '-q', 'origin', 'HEAD:PROJ-1-other').ok).toBe(true);

  expect(git(source, 'push', '-q', 'origin', 'main').ok).toBe(true);
});

test('a remote whose HEAD names another default branch keeps that one too', async () => {
  const { source, worktree, passes } = await setup();

  git(source, 'symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/develop');
  await installPushHook(worktree, { passes, inVm: false });
  git(worktree, 'commit', '-q', '--allow-empty', '-m', 'fix');

  const push = git(worktree, 'push', 'origin', 'HEAD:develop');

  expect(push.ok).toBe(false);
  expect(push.output).toContain('(develop)');
});

test('the repository’s own hooks still run in the worktree, with what git handed them', async () => {
  const { worktree, ran, passes } = await setup();

  await installPushHook(worktree, { passes, inVm: false });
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
  await installPushHook(worktree, { passes, inVm: false });
  git(worktree, 'commit', '-q', '--allow-empty', '-m', 'fix');

  expect(await readFile(ran, 'utf8')).toBe('custom\n');
  expect(git(worktree, 'push', 'origin', 'HEAD:main').ok).toBe(false);
});

test('a hooks path in the home directory, written with a tilde, is passed on to', async () => {
  const { source, worktree, ran, passes } = await setup();
  const home = join(source, '..');
  const hook = join(home, 'custom-hooks', 'pre-commit');

  git(source, 'config', 'core.hooksPath', '~/custom-hooks');
  await Bun.write(hook, `#!/bin/sh\necho custom >> "${ran}"\n`);
  await chmod(hook, 0o755);
  await installPushHook(worktree, { passes, inVm: false });
  pushing(worktree, { HOME: home }, 'commit', '-q', '--allow-empty', '-m', 'fix');

  expect(await Bun.file(ran).exists()).toBe(true);
  expect(await readFile(ran, 'utf8')).toBe('custom\n');
});

test("the owner's own push of the default branch goes through with a pass, once", async () => {
  const { worktree, passes } = await setup();

  await installPushHook(worktree, { passes, inVm: false });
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

  await installPushHook(worktree, { passes, inVm: false });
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

const PLACES: Record<string, (repository: Awaited<ReturnType<typeof setup>>) => Promise<void>> = {
  "the repository's hooks directory": async () => {},
  'a hooks path in the project': async ({ source, worktree, ran }) => {
    const hook = join(worktree, '.husky', 'pre-commit');

    git(source, 'config', 'core.hooksPath', '.husky');
    await Bun.write(hook, `#!/bin/sh\necho pre-commit >> "${ran}"\n`);
    await chmod(hook, 0o755);
  },
  "the owner's own hooks path": async ({ source, ran }) => {
    const hook = join(source, '..', 'owner-hooks', 'pre-commit');

    await rm(join(source, '.git', 'hooks', 'pre-commit'));
    await writeFile(join(source, '..', '.gitconfig'), '[core]\n\thooksPath = ~/owner-hooks\n');
    await Bun.write(hook, `#!/bin/sh\necho pre-commit >> "${ran}"\n`);
    await chmod(hook, 0o755);
  },
  "a hook Git's config names": async ({ source, ran }) => {
    git(source, 'config', 'hook.My.Lint.command', `echo pre-commit >> "${ran}"; true`);
    git(source, 'config', 'hook.My.Lint.event', 'pre-commit');
    await rm(join(source, '.git', 'hooks', 'pre-commit'));
  },
};

const commits = async (repository: Awaited<ReturnType<typeof setup>>) => {
  const { source, worktree, ran } = repository;

  const home = {
    HOME: join(source, '..'),
    GIT_CONFIG_GLOBAL: join(source, '..', '.gitconfig'),
  };

  await rm(ran, { force: true });

  expect(pushing(worktree, home, 'commit', '-q', '--allow-empty', '-m', 'fix').ok).toBe(true);

  return Bun.file(ran).exists();
};

test.each(Object.keys(PLACES))(
  'a hook from %s runs in a worktree here and not in one in a VM',
  async (place) => {
    const repository = await setup();
    const { worktree, passes } = repository;

    await PLACES[place]?.(repository);
    await installPushHook(worktree, { passes, inVm: false });
    expect(await commits(repository)).toBe(true);

    await installPushHook(worktree, { passes, inVm: true });
    expect(await commits(repository)).toBe(false);

    const push = git(worktree, 'push', 'origin', 'HEAD:main');

    expect(push.ok).toBe(false);
    expect(push.output).toContain('Visor never pushes the default branch');
    expect(git(worktree, 'push', '-q', 'origin', 'PROJ-1-fix').ok).toBe(true);
    expect(await Bun.file(repository.ran).exists()).toBe(false);

    await installPushHook(worktree, { passes, inVm: false });
    expect(await commits(repository)).toBe(true);
  },
);

test('the owner’s global worktree setting doesn’t stand in for the repository’s own', async () => {
  const repository = await setup();
  const { source, worktree, ran, passes } = repository;

  await writeFile(join(source, '..', '.gitconfig'), '[extensions]\n\tworktreeConfig = true\n');

  const before = process.env.GIT_CONFIG_GLOBAL;

  process.env.GIT_CONFIG_GLOBAL = join(source, '..', '.gitconfig');

  try {
    await installPushHook(worktree, { passes, inVm: true });
  } finally {
    if (before === undefined) delete process.env.GIT_CONFIG_GLOBAL;
    else process.env.GIT_CONFIG_GLOBAL = before;
  }

  expect(await commits(repository)).toBe(false);
  expect(await Bun.file(ran).exists()).toBe(false);
});

test('a repository’s worktree setting counts however it is spelled, and is left as it is', async () => {
  const repository = await setup();
  const { source, worktree, passes } = repository;

  git(source, 'config', 'extensions.worktreeConfig', 'yes');
  await installPushHook(worktree, { passes, inVm: true });

  expect(await commits(repository)).toBe(false);
  expect(git(source, 'config', '--local', 'extensions.worktreeConfig').output).toBe('yes\n');
});

test('checkouts, merges, rebases and cherry-picks skip the hooks too in a VM', async () => {
  const { source, worktree, ran, passes } = await setup();

  for (const hook of [
    'post-checkout',
    'post-commit',
    'post-index-change',
    'post-merge',
    'post-rewrite',
    'pre-rebase',
    'reference-transaction',
  ]) {
    const path = join(source, '.git', 'hooks', hook);

    await writeFile(path, `#!/bin/sh\necho ${hook} >> "${ran}"\n`);
    await chmod(path, 0o755);
  }

  await installPushHook(worktree, { passes, inVm: true });
  await writeFile(join(worktree, 'a.txt'), 'a\n');

  for (const args of [
    ['add', '-A'],
    ['commit', '-q', '-m', 'one'],
    ['switch', '-q', '-c', 'other', 'main'],
    ['commit', '-q', '--allow-empty', '-m', 'two'],
    ['merge', '-q', '--no-edit', 'PROJ-1-fix'],
    ['switch', '-q', '-c', 'third', 'main'],
    ['cherry-pick', 'PROJ-1-fix'],
    ['commit', '-q', '--amend', '-m', 'three'],
    ['rebase', '-q', '--force-rebase', 'main'],
    ['fetch', '-q', 'origin'],
  ]) {
    expect([args, git(worktree, ...args).ok]).toEqual([args, true]);
  }

  expect(await Bun.file(ran).exists()).toBe(false);
});

test('preparing a worktree again leaves a hook that its owner turned off, off', async () => {
  const repository = await setup();
  const { source, worktree, passes } = repository;

  await PLACES["a hook Git's config names"]?.(repository);
  git(source, 'config', 'extensions.worktreeConfig', 'true');
  git(worktree, 'config', '--worktree', 'hook.My.Lint.enabled', 'false');

  for (const inVm of [false, true, false]) {
    await installPushHook(worktree, { passes, inVm });
    expect(await commits(repository)).toBe(false);
  }
});

test('Visor’s own hooks are outside the repository, where no VM can change them', async () => {
  const { source, worktree, passes } = await setup();

  for (const inVm of [false, true]) {
    await installPushHook(worktree, { passes, inVm });

    const path = git(worktree, 'config', 'core.hooksPath').output.trim();

    expect(path).toStartWith(join(passes, '..', PUSH_HOOKS));
    expect(path).not.toStartWith(source);
  }
});

test('a hook file is replaced whole, so one that Git has open keeps its text', async () => {
  const { worktree, passes } = await setup();
  const hook = join(passes, '..', PUSH_HOOKS, 'passing', 'pre-push');

  await Bun.write(hook, 'an older Visor’s');

  const running = await open(hook);

  await installPushHook(worktree, { passes, inVm: false });
  expect(await running.readFile('utf8')).toBe('an older Visor’s');
  await running.close();
  expect(await readFile(hook, 'utf8')).toStartWith('#!/bin/sh');
});

test('a worktree of Visor 0.3.0 stops using hooks in its Git directory, which a VM can change', async () => {
  const repository = await setup();
  const { source, worktree, passes } = repository;
  const old = join(source, '.git', 'worktrees', 'PROJ-1-fix', PUSH_HOOKS);

  git(source, 'config', 'extensions.worktreeConfig', 'true');
  git(worktree, 'config', '--worktree', 'core.hooksPath', old);
  await Bun.write(join(old, 'pre-commit'), `#!/bin/sh\necho changed >> "${repository.ran}"\n`);
  await chmod(join(old, 'pre-commit'), 0o755);
  expect(await commits(repository)).toBe(true);

  await installPushHook(worktree, { passes, inVm: true });
  expect(await commits(repository)).toBe(false);
});
