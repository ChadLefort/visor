import { afterEach, expect, test } from 'bun:test';
import { join } from 'node:path';

import type { GitAction } from '@visor/shared/git/git';

import { commitIn, gitAt, gitPanel, makeRepo, removeRepos, setGitIdentity } from '../repo.fixture';

setGitIdentity();

afterEach(removeRepos);

test('deleting a branch with commits nowhere else lists them, and undo brings the branch back', async () => {
  const { root, path } = await makeRepo();
  const panel = gitPanel(join(root, 'passes'));
  const directory = { folder: path };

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

  const [entry] = (await panel.git.undoList(directory)).entries;

  expect(entry).toMatchObject({
    summary: 'Delete branch spike',
    moves: [{ ref: 'refs/heads/spike', before: tip }],
  });
  expect(await panel.git.undo(directory, { id: entry.id, override: false })).toMatchObject({
    outcome: 'done',
  });
  expect(gitAt(path, 'rev-parse', 'spike')).toBe(tip);
  expect(gitAt(path, 'for-each-ref', 'refs/visor')).toBe('');
});

test('a branch with nothing of its own deletes without a confirm, and the current one not at all', async () => {
  const { root, path } = await makeRepo();
  const panel = gitPanel(join(root, 'passes'));
  const directory = { folder: path };

  gitAt(path, 'branch', 'copy');

  expect(await panel.git.preview(directory, { kind: 'branch-delete', name: 'copy' })).toMatchObject(
    {
      lost: [],
    },
  );
  expect(
    await panel.git.action(directory, {
      action: { kind: 'branch-delete', name: 'copy' },
      override: false,
    }),
  ).toMatchObject({ outcome: 'done' });
  expect(
    (await panel.git.preview(directory, { kind: 'branch-delete', name: 'main' })).refused,
  ).toBe('main is checked out here.');
});

test("a commit's undo keeps its changes staged, and a created branch's undo removes it", async () => {
  const { root, path } = await makeRepo();
  const panel = gitPanel(join(root, 'passes'));
  const directory = { folder: path };
  const first = gitAt(path, 'rev-parse', 'HEAD');

  await Bun.write(join(path, 'new.txt'), 'new\n');
  await panel.git.action(directory, {
    action: { kind: 'stage', selection: { paths: ['new.txt'] } },
    override: false,
  });
  await panel.git.action(directory, {
    action: { kind: 'commit', message: 'Add new' },
    override: false,
  });
  await panel.git.action(directory, {
    action: { kind: 'branch-create', name: 'later', at: 'HEAD' },
    override: false,
  });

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
  const { root, path } = await makeRepo();
  const panel = gitPanel(join(root, 'passes'));
  const directory = { folder: path };

  await Bun.write(join(path, 'a.txt'), 'a\n');
  await panel.git.action(directory, {
    action: { kind: 'stage', selection: { paths: ['a.txt'] } },
    override: false,
  });
  await panel.git.action(directory, { action: { kind: 'commit', message: 'A' }, override: false });
  await commitIn(path, 'B by hand', { 'b.txt': 'b\n' });

  const [entry] = (await panel.git.undoList(directory)).entries;

  expect(entry.blocked).toBe('main moved since.');
  expect(await panel.git.undo(directory, { id: entry.id, override: false })).toMatchObject({
    outcome: 'refused',
    reason: 'changed',
  });
});

test("a created branch's undo refuses while the branch is checked out", async () => {
  const { root, path } = await makeRepo();
  const panel = gitPanel(join(root, 'passes'));
  const directory = { folder: path };
  const tip = gitAt(path, 'rev-parse', 'HEAD');

  await panel.git.action(directory, {
    action: { kind: 'branch-create', name: 'later', at: 'HEAD' },
    override: false,
  });
  gitAt(path, 'switch', '-q', 'later');

  const [entry] = (await panel.git.undoList(directory)).entries;

  expect(await panel.git.undo(directory, { id: entry.id, override: false })).toMatchObject({
    outcome: 'refused',
    reason: 'changed',
    message: 'later is checked out here. Check out another branch first.',
  });
  expect(gitAt(path, 'rev-parse', 'later')).toBe(tip);
});

test("a restored branch's undo refuses while the branch is checked out", async () => {
  const { root, path } = await makeRepo();
  const panel = gitPanel(join(root, 'passes'));
  const directory = { folder: path };
  const tip = gitAt(path, 'rev-parse', 'HEAD');

  gitAt(path, 'branch', 'spike');
  await panel.git.action(directory, {
    action: { kind: 'branch-delete', name: 'spike' },
    override: false,
  });

  const [deleted] = (await panel.git.undoList(directory)).entries;

  await panel.git.undo(directory, { id: deleted.id, override: false });
  gitAt(path, 'switch', '-q', 'spike');

  const [restored] = (await panel.git.undoList(directory)).entries;

  expect(await panel.git.undo(directory, { id: restored.id, override: false })).toMatchObject({
    outcome: 'refused',
    reason: 'changed',
    message: 'spike is checked out here. Check out another branch first.',
  });
  expect(gitAt(path, 'rev-parse', 'spike')).toBe(tip);
});

test("a repository's first commit can be undone, and its changes stay staged", async () => {
  const { root, path } = await makeRepo();
  const panel = gitPanel(join(root, 'passes'));
  const directory = { folder: path };

  gitAt(path, 'switch', '-q', '--orphan', 'fresh');
  await Bun.write(join(path, 'new.txt'), 'new\n');
  gitAt(path, 'add', 'new.txt');
  expect(
    await panel.git.action(directory, {
      action: { kind: 'commit', message: 'First' },
      override: false,
    }),
  ).toMatchObject({ outcome: 'done' });

  const [entry] = (await panel.git.undoList(directory)).entries;

  expect(await panel.git.undo(directory, { id: entry.id, override: false })).toMatchObject({
    outcome: 'done',
  });
  expect(gitAt(path, 'branch', '--list', 'fresh')).toBe('');
  expect(gitAt(path, 'ls-files')).toBe('new.txt');
});
