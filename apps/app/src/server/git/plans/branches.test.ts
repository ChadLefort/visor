import { afterEach, expect, test } from 'bun:test';
import { join } from 'node:path';

import type { GitAction } from '@visor/shared/git/git';

import { commitIn, gitAt, openPanel, removeRepos, setGitIdentity } from '../repo.fixture';

setGitIdentity();

afterEach(removeRepos);

test('deleting a branch with commits nowhere else lists them, and undo brings the branch back', async () => {
  const { path, panel, directory, undoLast } = await openPanel();

  gitAt(path, 'switch', '-q', '-c', 'spike');
  await commitIn(path, 'Try the cube', { 'cube.txt': 'x\n' });
  gitAt(path, 'switch', '-q', 'main');

  const tip = gitAt(path, 'rev-parse', 'spike');
  const action: GitAction = { kind: 'branch-delete', name: 'spike' };
  const preview = await panel.git.preview(directory, action);

  expect(preview.lost).toEqual([`${tip.slice(0, 7)} Try the cube, on no other branch`]);
  expect(preview.confirm).toBeString();

  const deleted = await panel.confirmed(path, action);

  expect(deleted).toMatchObject({ outcome: 'done' });
  expect(gitAt(path, 'branch', '--list', 'spike')).toBe('');
  expect(gitAt(path, 'for-each-ref', '--format=%(objectname)', 'refs/visor/deleted')).toBe(tip);

  expect(
    (await panel.git.refs(directory, { kind: 'branch', query: '' })).refs.map((ref) => ref.name),
  ).toEqual(['main']);

  expect((await panel.git.undoList(directory)).entries[0]).toMatchObject({
    summary: 'Delete branch spike',
    moves: [{ ref: 'refs/heads/spike', before: tip }],
  });
  expect(await undoLast()).toMatchObject({
    outcome: 'done',
  });
  expect(gitAt(path, 'rev-parse', 'spike')).toBe(tip);
  expect(gitAt(path, 'for-each-ref', 'refs/visor')).toBe('');
});

test('a branch with nothing of its own deletes without a confirm, and the current one not at all', async () => {
  const { path, panel, directory, act } = await openPanel();

  gitAt(path, 'branch', 'copy');

  expect(await panel.git.preview(directory, { kind: 'branch-delete', name: 'copy' })).toMatchObject(
    {
      lost: [],
    },
  );
  expect(await act({ kind: 'branch-delete', name: 'copy' })).toMatchObject({ outcome: 'done' });
  expect(
    (await panel.git.preview(directory, { kind: 'branch-delete', name: 'main' })).refused,
  ).toBe('main is checked out here.');
});

test("a commit's undo keeps its changes staged, and a created branch's undo removes it", async () => {
  const { path, panel, directory, act } = await openPanel();
  const first = gitAt(path, 'rev-parse', 'HEAD');

  await Bun.write(join(path, 'new.txt'), 'new\n');
  await act({ kind: 'stage', selection: { paths: ['new.txt'] } });
  await act({ kind: 'commit', message: 'Add new' });
  await act({ kind: 'branch-create', name: 'later', at: 'HEAD' });

  const [created, committed] = (await panel.git.undoList(directory)).entries;

  expect([created.summary, committed.summary]).toEqual([
    'Create branch later at HEAD',
    'Commit 1 file: Add new',
  ]);

  await panel.git.undo(directory, { id: created.id, override: false });
  expect(gitAt(path, 'branch', '--list', 'later')).toBe('');

  await panel.git.undo(directory, { id: committed.id, override: false });
  expect(gitAt(path, 'rev-parse', 'HEAD')).toBe(first);
  expect(gitAt(path, 'diff', '--cached', '--name-only')).toBe('new.txt');
});

test('undo refuses once the branch has moved on since', async () => {
  const { path, panel, directory, act } = await openPanel();

  await Bun.write(join(path, 'a.txt'), 'a\n');
  await act({ kind: 'stage', selection: { paths: ['a.txt'] } });
  await act({ kind: 'commit', message: 'A' });
  await commitIn(path, 'B by hand', { 'b.txt': 'b\n' });

  const [entry] = (await panel.git.undoList(directory)).entries;

  expect(entry.blocked).toBe('main moved since.');
  expect(await panel.git.undo(directory, { id: entry.id, override: false })).toMatchObject({
    outcome: 'refused',
    reason: 'changed',
  });
});

test("a created branch's undo refuses while the branch is checked out", async () => {
  const { path, act, undoLast } = await openPanel();
  const tip = gitAt(path, 'rev-parse', 'HEAD');

  await act({ kind: 'branch-create', name: 'later', at: 'HEAD' });
  gitAt(path, 'switch', '-q', 'later');

  expect(await undoLast()).toMatchObject({
    outcome: 'refused',
    reason: 'changed',
    message: 'later is checked out here. Check out another branch first.',
  });
  expect(gitAt(path, 'rev-parse', 'later')).toBe(tip);
});

test("a restored branch's undo refuses while the branch is checked out", async () => {
  const { path, act, undoLast } = await openPanel();
  const tip = gitAt(path, 'rev-parse', 'HEAD');

  gitAt(path, 'branch', 'spike');
  await act({ kind: 'branch-delete', name: 'spike' });

  await undoLast();
  gitAt(path, 'switch', '-q', 'spike');

  expect(await undoLast()).toMatchObject({
    outcome: 'refused',
    reason: 'changed',
    message: 'spike is checked out here. Check out another branch first.',
  });
  expect(gitAt(path, 'rev-parse', 'spike')).toBe(tip);
});

test("a repository's first commit can be undone, and its changes stay staged", async () => {
  const { path, act, undoLast } = await openPanel();

  gitAt(path, 'switch', '-q', '--orphan', 'fresh');
  await Bun.write(join(path, 'new.txt'), 'new\n');
  gitAt(path, 'add', 'new.txt');
  expect(await act({ kind: 'commit', message: 'First' })).toMatchObject({ outcome: 'done' });

  expect(await undoLast()).toMatchObject({
    outcome: 'done',
  });
  expect(gitAt(path, 'branch', '--list', 'fresh')).toBe('');
  expect(gitAt(path, 'ls-files')).toBe('new.txt');
});
