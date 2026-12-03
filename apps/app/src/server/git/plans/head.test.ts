import { afterEach, expect, test } from 'bun:test';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import type { GitAction } from '@visor/shared/git/git';

import {
  commitIn,
  gitAt,
  gitPanel,
  makeRepo,
  removeRepos,
  setGitIdentity,
  writeIn,
} from '../repo.fixture';

setGitIdentity();

afterEach(removeRepos);

test('a hard reset needs a confirm, says the changes it drops, and undo puts the commits back', async () => {
  const { root, path } = await makeRepo();
  const panel = gitPanel(join(root, 'passes'));
  const directory = { folder: path };
  const first = gitAt(path, 'rev-parse', 'HEAD');
  const tip = await commitIn(path, 'Add the cake', { 'cake.txt': 'cake\n' });

  await writeIn(path, 'README.md', 'edited\n');

  const action: GitAction = { kind: 'reset', to: first, mode: 'hard' };

  expect(await panel.git.action(directory, { action, override: false })).toMatchObject({
    outcome: 'refused',
    reason: 'confirm',
  });
  expect((await panel.git.preview(directory, action)).lost).toEqual([
    '1 commit leaves main, and Undo brings it back.',
    'Uncommitted changes to 1 file are thrown away, and Undo can’t bring them back.',
  ]);
  expect(await panel.confirmed(path, action)).toMatchObject({ outcome: 'done' });
  expect(gitAt(path, 'rev-parse', 'HEAD')).toBe(first);
  expect(await readFile(join(path, 'README.md'), 'utf8')).toBe('hello\n');

  const [entry] = (await panel.git.undoList(directory)).entries;

  expect(await panel.git.undo(directory, { id: entry.id, override: false })).toMatchObject({
    outcome: 'done',
  });
  expect(gitAt(path, 'rev-parse', 'HEAD')).toBe(tip);
});

for (const [mode, left] of [
  ['soft', 'A  cake.txt'],
  ['mixed', '?? cake.txt'],
] as const) {
  test(`a ${mode} reset keeps the commit's changes, and its undo leaves the checkout as it was`, async () => {
    const { root, path } = await makeRepo();
    const panel = gitPanel(join(root, 'passes'));
    const directory = { folder: path };
    const first = gitAt(path, 'rev-parse', 'HEAD');
    const tip = await commitIn(path, 'Add the cake', { 'cake.txt': 'cake\n' });

    await panel.confirmed(path, { kind: 'reset', to: first, mode });
    expect(gitAt(path, 'status', '--porcelain')).toBe(left);

    const [entry] = (await panel.git.undoList(directory)).entries;

    await panel.git.undo(directory, { id: entry.id, override: false });
    expect([gitAt(path, 'rev-parse', 'HEAD'), gitAt(path, 'status', '--porcelain')]).toEqual([
      tip,
      '',
    ]);
  });
}

test('a revert adds a commit that undoes another, and undo takes it away', async () => {
  const { root, path } = await makeRepo();
  const panel = gitPanel(join(root, 'passes'));
  const directory = { folder: path };
  const cake = await commitIn(path, 'Add the cake', { 'cake.txt': 'cake\n' });

  expect(
    await panel.git.action(directory, {
      action: { kind: 'revert', commit: cake },
      override: false,
    }),
  ).toMatchObject({ outcome: 'done' });
  expect(gitAt(path, 'log', '-1', '--format=%s')).toBe('Revert "Add the cake"');
  expect(gitAt(path, 'ls-files')).toBe('README.md');

  const [entry] = (await panel.git.undoList(directory)).entries;

  await panel.git.undo(directory, { id: entry.id, override: false });
  expect(gitAt(path, 'rev-parse', 'HEAD')).toBe(cake);
});

test('checking out a remote branch makes a local one tracking it, and a commit detaches', async () => {
  const { root, path } = await makeRepo();
  const panel = gitPanel(join(root, 'passes'));
  const directory = { folder: path };
  const first = gitAt(path, 'rev-parse', 'HEAD');

  gitAt(root, 'init', '-q', '--bare', join(root, 'origin.git'));
  gitAt(path, 'remote', 'add', 'origin', join(root, 'origin.git'));
  gitAt(path, 'switch', '-q', '-c', 'portal');
  await commitIn(path, 'Open a portal', { 'portal.txt': 'x\n' });
  gitAt(path, 'push', '-q', 'origin', 'portal');
  gitAt(path, 'switch', '-q', 'main');
  gitAt(path, 'branch', '-q', '-D', 'portal');
  gitAt(path, 'fetch', '-q', 'origin');

  const run = (ref: string) =>
    panel.git.action(directory, { action: { kind: 'checkout', ref }, override: false });

  expect(
    (await panel.git.preview(directory, { kind: 'checkout', ref: 'origin/portal' })).details,
  ).toEqual(['Makes portal, tracking origin/portal.']);
  expect(await run('origin/portal')).toMatchObject({ outcome: 'done' });
  expect(gitAt(path, 'rev-parse', '--abbrev-ref', 'portal@{upstream}')).toBe('origin/portal');
  expect((await panel.git.preview(directory, { kind: 'checkout', ref: 'portal' })).refused).toBe(
    'portal is checked out already.',
  );
  expect(await run(first)).toMatchObject({ outcome: 'done' });
  expect(gitAt(path, 'rev-parse', '--abbrev-ref', 'HEAD')).toBe('HEAD');
});
