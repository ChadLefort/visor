import { afterEach, beforeAll, expect, test } from 'bun:test';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import type { GitAction } from '@visor/shared/git';

import {
  commitIn,
  gitAt,
  gitPanel,
  IDENTITY,
  makeRepo,
  removeRepos,
  writeIn,
} from '../repo.fixture';

beforeAll(() => {
  Object.assign(process.env, IDENTITY);
});

afterEach(removeRepos);

const LINES = Array.from({ length: 30 }, (_, at) => `line ${at + 1}`);
const text = (lines: string[]) => `${lines.join('\n')}\n`;

// A tracked file changed in two places far enough apart to make two hunks.
const twoHunks = async () => {
  const { root, path } = await makeRepo({ 'notes.txt': text(LINES), '.gitignore': 'secret.env\n' });

  const changed = LINES.map((line, at) =>
    at === 1 ? 'top changed' : at === 27 ? 'bottom changed' : line,
  );

  await writeIn(path, 'notes.txt', text(changed));

  return { root, path, panel: gitPanel(join(root, 'passes')) };
};

test('one hunk stages on its own, then unstages again', async () => {
  const { path, panel } = await twoHunks();
  const folder = { folder: path };
  const before = await panel.git.file(folder, 'notes.txt', 'unstaged');

  expect(before.hunks.length).toBe(2);

  const staged = await panel.git.action(folder, {
    action: { kind: 'stage', selection: { path: 'notes.txt', hunk: before.hunks[1].id } },
    override: false,
  });

  expect(staged.outcome).toBe('done');
  expect(gitAt(path, 'diff', '--cached')).toContain('+bottom changed');
  expect(gitAt(path, 'diff', '--cached')).not.toContain('+top changed');

  const inIndex = await panel.git.file(folder, 'notes.txt', 'staged');

  await panel.git.action(folder, {
    action: { kind: 'unstage', selection: { path: 'notes.txt', hunk: inIndex.hunks[0].id } },
    override: false,
  });

  expect(gitAt(path, 'diff', '--cached')).toBe('');
});

test('discarding a hunk needs its preview, and leaves the other hunk alone', async () => {
  const { path, panel } = await twoHunks();
  const folder = { folder: path };
  const [top] = (await panel.git.file(folder, 'notes.txt', 'unstaged')).hunks;
  const action: GitAction = { kind: 'discard', selection: { path: 'notes.txt', hunk: top.id } };

  const unconfirmed = await panel.git.action(folder, { action, override: false });

  expect(unconfirmed).toMatchObject({ outcome: 'refused', reason: 'confirm' });
  expect(await panel.confirmed(path, action)).toMatchObject({ outcome: 'done' });

  const now = await readFile(join(path, 'notes.txt'), 'utf8');

  expect(now).toContain('line 2\n');
  expect(now).toContain('bottom changed');
});

test("a preview's confirm stops working once what it would discard changes", async () => {
  const { path, panel } = await twoHunks();
  const folder = { folder: path };
  const action: GitAction = { kind: 'discard', selection: { paths: ['notes.txt'] } };
  const preview = await panel.git.preview(folder, action);

  expect(preview.lost).toEqual(['Unstaged changes to notes.txt']);

  await writeIn(path, 'notes.txt', 'written since the preview\n');

  const result = await panel.git.action(folder, {
    action,
    confirm: preview.confirm,
    override: false,
  });

  expect(result).toMatchObject({ outcome: 'refused', reason: 'changed' });
  expect(await readFile(join(path, 'notes.txt'), 'utf8')).toBe('written since the preview\n');
});

test('discarding a folder restores its tracked files and moves its untracked ones to the Trash, never ignored ones', async () => {
  const { path, panel } = await twoHunks();

  await commitIn(path, 'Docs', { 'docs/a.md': 'a\n' });
  await writeIn(path, 'docs/a.md', 'changed\n');
  await writeIn(path, 'docs/new.md', 'new\n');
  await writeIn(path, 'secret.env', 'TOKEN=1\n');

  const action: GitAction = { kind: 'discard', selection: { paths: ['docs'] } };
  const preview = await panel.git.preview({ folder: path }, action);

  expect(preview.lost).toEqual(['Unstaged changes to docs/a.md']);
  expect(preview.details).toEqual(['docs/new.md is moved to the Trash']);
  expect(await panel.confirmed(path, action)).toMatchObject({ outcome: 'done' });
  expect(gitAt(path, 'status', '--porcelain', '--', 'docs')).toBe('');
  expect(panel.trashed).toEqual([join(path, 'docs/new.md')]);
  expect(await Bun.file(join(path, 'secret.env')).exists()).toBe(true);

  const ignored = await panel.git.preview(
    { folder: path },
    { kind: 'discard', selection: { paths: ['secret.env'] } },
  );

  expect(ignored.refused).toContain('Git ignores secret.env');
});

test('a commit runs the hooks, and a hook that says no is reported in its own words', async () => {
  const { path, panel } = await twoHunks();
  const hook = join(path, '.git', 'hooks', 'pre-commit');

  await Bun.write(hook, '#!/bin/sh\necho "Lint found 2 problems" >&2\nexit 1\n');
  gitAt(path, 'add', 'notes.txt');
  Bun.spawnSync(['chmod', '+x', hook]);

  const action: GitAction = { kind: 'commit', message: 'Change the notes' };
  const failed = await panel.git.action({ folder: path }, { action, override: false });

  expect(failed).toMatchObject({ outcome: 'failed' });
  expect(failed.outcome === 'failed' && failed.output).toContain('Lint found 2 problems');

  await Bun.write(hook, '#!/bin/sh\nexit 0\n');

  const done = await panel.git.action({ folder: path }, { action, override: false });

  expect(done).toMatchObject({ outcome: 'done' });
  expect(gitAt(path, 'log', '-1', '--format=%s %an')).toBe('Change the notes Owner');
});

test('nothing runs while an agent works in the checkout, unless the owner overrides', async () => {
  const { root, path } = await twoHunks();
  const panel = gitPanel(join(root, 'passes'), ['TEST-431']);
  const action: GitAction = { kind: 'stage', selection: { paths: ['notes.txt'] } };

  expect(await panel.git.action({ folder: path }, { action, override: false })).toMatchObject({
    outcome: 'refused',
    reason: 'agent-running',
  });
  expect(gitAt(path, 'diff', '--cached')).toBe('');
  expect(await panel.git.action({ folder: path }, { action, override: true })).toMatchObject({
    outcome: 'done',
  });
});
