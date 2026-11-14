import { expect, it } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { readSource } from './source';

it('fingerprints tracked contents independently of staging and untracked files', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'bench-source-'));

  const git = (...args: string[]) => {
    const child = Bun.spawnSync(['git', ...args], {
      cwd: directory,
      env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' },
    });

    expect(child.exitCode).toBe(0);
  };

  try {
    git('init', '-q');
    await Bun.write(join(directory, 'tracked'), 'first');
    git('add', '.');
    git(
      '-c',
      'user.name=Fixture',
      '-c',
      'user.email=fixture@example.invalid',
      'commit',
      '-qm',
      'Seed',
    );

    const clean = await readSource(directory);

    expect(clean.dirty).toBe(false);
    expect(await readSource(directory)).toEqual(clean);
    await Bun.write(join(directory, 'tracked'), 'second');

    const unstaged = await readSource(directory);

    expect(unstaged.dirty).toBe(true);
    expect(unstaged.sourceFingerprint).not.toBe(clean.sourceFingerprint);
    git('add', '.');

    const staged = await readSource(directory);

    expect(staged.sourceFingerprint).toBe(unstaged.sourceFingerprint);
    git('update-index', '--chmod=+x', 'tracked');
    expect((await readSource(directory)).sourceFingerprint).toBe(staged.sourceFingerprint);
    git('rm', '--cached', '-q', '-f', 'tracked');
    expect((await readSource(directory)).sourceFingerprint).toBe(staged.sourceFingerprint);
    git('add', 'tracked');
    await Bun.write(join(directory, 'untracked'), 'one');

    const untracked = await readSource(directory);

    await Bun.write(join(directory, 'untracked'), 'two');
    expect((await readSource(directory)).sourceFingerprint).toBe(untracked.sourceFingerprint);
    expect(untracked.sourceFingerprint).toBe(staged.sourceFingerprint);
    expect(untracked.sha).toBe(clean.sha);
    await rm(join(directory, 'tracked'));

    const deleted = await readSource(directory);

    git('add', '-u');
    expect((await readSource(directory)).sourceFingerprint).toBe(deleted.sourceFingerprint);
    git(
      '-c',
      'user.name=Fixture',
      '-c',
      'user.email=fixture@example.invalid',
      'commit',
      '-qm',
      'Delete',
    );
    expect((await readSource(directory)).sourceFingerprint).toBe(deleted.sourceFingerprint);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
