import { expect, test } from 'bun:test';
import { chmod, mkdir, mkdtemp, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { installGitHooks } from './install';

const repository = async () => {
  const root = await mkdtemp(join(tmpdir(), 'pi-git-hooks-'));

  Bun.spawnSync(['git', 'init', '--quiet', '--initial-branch=main', root], { env: process.env });

  return root;
};

test('installs both hooks once, leaves current ones alone, replaces its own, keeps a hand-written one, and skips a directory without git', async () => {
  const root = await repository();
  const hook = join(root, '.git/hooks/pre-commit');
  const merge = join(root, '.git/hooks/pre-merge-commit');

  try {
    expect(await installGitHooks(root)).toEqual({
      'pre-commit': 'installed',
      'pre-merge-commit': 'installed',
    });
    expect(await Bun.file(hook).text()).toContain('fmt --staged');
    expect(await Bun.file(merge).text()).toContain('run check');
    expect((await stat(hook)).mode & 0o111).toBeTruthy();
    expect((await stat(merge)).mode & 0o111).toBeTruthy();

    const installed = await Bun.file(hook).text();

    await chmod(hook, 0o555);
    expect(await installGitHooks(root)).toEqual({
      'pre-commit': 'current',
      'pre-merge-commit': 'current',
    });
    await chmod(hook, 0o755);

    await writeFile(hook, '#!/bin/sh\n# Installed by tooling/git-hooks.ts on bun install.\n');
    expect((await installGitHooks(root)) as object).toMatchObject({ 'pre-commit': 'installed' });
    expect(await Bun.file(hook).text()).toBe(installed);

    await writeFile(merge, '#!/bin/sh\necho mine\n');
    expect(await installGitHooks(root)).toEqual({
      'pre-commit': 'current',
      'pre-merge-commit': 'kept',
    });
    expect(await Bun.file(merge).text()).toContain('echo mine');

    const plain = await mkdtemp(join(tmpdir(), 'pi-no-git-'));

    expect(await installGitHooks(plain)).toBe('skipped');
    await rm(plain, { recursive: true, force: true });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

const standIn = `#!/bin/sh
echo "$*" >> "$CALLS"
if [ "$1 $2" = "run check" ]; then
  echo "desktop:typecheck skipped: no SDK"
  if [ -n "$CHECK_FAILS" ]; then
    echo "lint: 1 problem"
    exit 1
  fi
fi
`;

test('every package script the hooks run exists, so no worktree skips a step by mistake', async () => {
  const root = await repository();

  try {
    await installGitHooks(root);

    const { scripts } = await Bun.file(join(import.meta.dir, '../../package.json')).json();

    const hooks = await Promise.all(
      ['pre-commit', 'pre-merge-commit'].map((name) =>
        Bun.file(join(root, '.git/hooks', name)).text(),
      ),
    );

    const named = hooks.flatMap((hook) =>
      [...hook.matchAll(/"\$bun" run (?:--\S+ )*(\S+)/g)].map((match) => match[1]),
    );

    expect(named).toContain('format:spacing:staged');
    expect(named).toContain('swift:format');
    expect(named.filter((name) => !(name in scripts))).toEqual([]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('a commit and a merge commit both run the whole check, and a failing check stops either', async () => {
  const root = await repository();
  const bin = await mkdtemp(join(tmpdir(), 'pi-git-hooks-bin-'));
  const calls = join(bin, 'calls');

  await writeFile(join(bin, 'bun'), standIn);
  await chmod(join(bin, 'bun'), 0o755);

  const git = (args: string[], fails = false) =>
    Bun.spawnSync(['git', ...args], {
      cwd: root,
      env: {
        ...process.env,
        PATH: `${bin}:${process.env.PATH}`,
        CALLS: calls,
        CHECK_FAILS: fails ? '1' : '',
        GIT_AUTHOR_NAME: 'Test',
        GIT_AUTHOR_EMAIL: 'test@example.com',
        GIT_COMMITTER_NAME: 'Test',
        GIT_COMMITTER_EMAIL: 'test@example.com',
      },
    });

  const commit = async (file: string, fails = false) => {
    await writeFile(join(root, file), file);
    git(['add', file]);

    return git(['commit', '--quiet', '-m', file], fails);
  };

  try {
    await installGitHooks(root);

    const passed = await commit('a.txt');

    expect(passed.exitCode).toBe(0);
    // oxlint-disable-next-line visor/comments -- Git passes a hook's output on to stderr
    // Git hands a hook's output to stderr, which shows only what the check skipped.
    expect(passed.stdout.toString() + passed.stderr.toString()).toBe(
      'desktop:typecheck skipped: no SDK\n',
    );
    expect(await Bun.file(calls).text()).toContain('run check');

    const refused = await commit('b.txt', true);

    expect(refused.exitCode).not.toBe(0);
    expect(refused.stdout.toString() + refused.stderr.toString()).toContain('lint: 1 problem');

    git(['checkout', '--quiet', '-b', 'side']);
    expect((await commit('c.txt')).exitCode).toBe(0);
    git(['checkout', '--quiet', 'main']);
    expect((await commit('d.txt')).exitCode).toBe(0);
    await rm(calls);

    const merge = git(['merge', '--no-ff', '--quiet', '-m', 'Merge side', 'side'], true);

    expect(merge.exitCode).not.toBe(0);
    expect(merge.stdout.toString() + merge.stderr.toString()).toContain('lint: 1 problem');
    expect(await Bun.file(calls).text()).toBe('run check\n');

    git(['merge', '--abort']);

    await mkdir(join(root, 'apps/frame/android'), { recursive: true });

    const android = await commit('apps/frame/android/Main.kt');

    expect(android.exitCode).toBe(0);
    expect(android.stderr.toString()).toContain('bun run frame:test:kotlin');
  } finally {
    await rm(root, { recursive: true, force: true });
    await rm(bin, { recursive: true, force: true });
  }
});
