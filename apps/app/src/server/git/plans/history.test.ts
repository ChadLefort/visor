import { afterEach, beforeAll, expect, test } from 'bun:test';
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

// main and a feature branch that both changed shared.txt since they parted.
const parted = async (conflicting: boolean) => {
  const { root, path } = await makeRepo({ 'shared.txt': 'start\n' });

  gitAt(path, 'switch', '-q', '-c', 'feature');
  await commitIn(path, 'Feature one', { 'feature.txt': '1\n' });
  await commitIn(
    path,
    'Feature two',
    conflicting ? { 'shared.txt': 'feature\n' } : { 'other.txt': '2\n' },
  );
  gitAt(path, 'switch', '-q', 'main');
  await commitIn(path, 'Main moves on', { 'shared.txt': 'main\n' });
  gitAt(path, 'switch', '-q', 'feature');

  return { root, path, panel: gitPanel(join(root, 'passes')) };
};

test("a rebase onto a branch it already has says so, rather than asking to stash a checkout's changes first", async () => {
  const { path } = await makeRepo({ 'shared.txt': 'start\n' });
  const panel = gitPanel(join(path, '..', 'passes'));

  gitAt(path, 'switch', '-q', '-c', 'feature');
  await commitIn(path, 'Feature one', { 'feature.txt': '1\n' });
  await writeIn(path, 'shared.txt', 'edited\n');

  expect(await panel.git.preview({ folder: path }, { kind: 'rebase', onto: 'main' })).toMatchObject(
    {
      refused: 'feature already has everything on main.',
      alternatives: [],
    },
  );
});

test('a rebase preview counts the commits and names what would conflict, then the rebase stops there', async () => {
  const { path, panel } = await parted(true);
  const folder = { folder: path };
  const preview = await panel.git.preview(folder, { kind: 'rebase', onto: 'main' });

  expect(preview).toMatchObject({
    summary: 'Rebase feature (2 commits) onto main',
    conflicts: ['shared.txt'],
    undoable: true,
  });

  const stopped = await panel.git.action(folder, {
    action: { kind: 'rebase', onto: 'main' },
    override: false,
  });

  expect(stopped).toMatchObject({
    outcome: 'stopped',
    operation: { kind: 'rebase', conflicts: ['shared.txt'] },
  });

  const status = await panel.git.status(folder);

  expect(status.operation).toMatchObject({ kind: 'rebase', onto: 'main', step: 2, total: 2 });

  // The conflicted file reads against HEAD, its markers as added lines, in hunks that number.
  const conflicted = await panel.git.file(folder, 'shared.txt', 'unstaged');

  expect(conflicted.patch).toContain('+<<<<<<< ');
  expect(conflicted.hunks).toEqual([expect.objectContaining({ oldStart: 1, newStart: 1 })]);

  const blocked = await panel.git.preview(folder, { kind: 'continue' });

  expect(blocked.refused).toContain('shared.txt');
  expect(await panel.confirmed(path, { kind: 'abort' })).toMatchObject({ outcome: 'done' });
  expect((await panel.git.status(folder)).operation).toBeNull();
});

test('resolving and staging the conflict lets the rebase continue', async () => {
  const { path, panel } = await parted(true);
  const folder = { folder: path };

  await panel.git.action(folder, { action: { kind: 'rebase', onto: 'main' }, override: false });
  await Bun.write(join(path, 'shared.txt'), 'both\n');
  await panel.git.action(folder, {
    action: { kind: 'stage', selection: { paths: ['shared.txt'] } },
    override: false,
  });

  expect(
    await panel.git.action(folder, { action: { kind: 'continue' }, override: false }),
  ).toMatchObject({ outcome: 'done' });
  expect(gitAt(path, 'log', '--format=%s', 'main..feature').split('\n')).toEqual([
    'Feature two',
    'Feature one',
  ]);
});

test('a rebase is undone from the reflog, back to the commits it replaced', async () => {
  const { path, panel } = await parted(false);
  const folder = { folder: path };
  const before = gitAt(path, 'rev-parse', 'feature');

  const done = await panel.git.action(folder, {
    action: { kind: 'rebase', onto: 'main' },
    override: false,
  });

  expect(done).toMatchObject({ outcome: 'done' });

  const { entries } = await panel.git.undoList(folder);

  expect(entries[0]).toMatchObject({ summary: 'Rebase feature (2 commits) onto main' });
  expect(entries[0].id).toBe(done.outcome === 'done' ? (done.undo ?? 'missing') : 'not done');
  expect(await panel.git.undo(folder, { id: entries[0].id, override: false })).toMatchObject({
    outcome: 'done',
  });
  expect(gitAt(path, 'rev-parse', 'feature')).toBe(before);
  expect((await panel.git.undoList(folder)).entries.map((entry) => entry.id)).not.toContain(
    entries[0].id,
  );
});

test('a branch no worktree has checked out takes a merge, fast-forward or copy without a checkout', async () => {
  const { path, panel } = await parted(false);
  const folder = { folder: path };

  // From feature's checkout: merge feature into main, which isn't checked out anywhere.
  const merged = await panel.git.action(folder, {
    action: { kind: 'merge', branch: 'feature', into: 'main' },
    override: false,
  });

  expect(merged).toMatchObject({ outcome: 'done' });
  expect(gitAt(path, 'log', '-1', '--format=%s %P', 'main')).toStartWith(
    "Merge branch 'feature' into main",
  );
  expect(gitAt(path, 'status', '--porcelain')).toBe('');

  gitAt(path, 'branch', 'behind', 'main~1');

  expect(
    await panel.git.preview(folder, { kind: 'fast-forward', branch: 'behind', to: 'main' }),
  ).toMatchObject({
    summary: 'Fast-forward behind by 3 commits to main',
  });
  await panel.git.action(folder, {
    action: { kind: 'fast-forward', branch: 'behind', to: 'main' },
    override: false,
  });
  expect(gitAt(path, 'rev-parse', 'behind')).toBe(gitAt(path, 'rev-parse', 'main'));

  gitAt(path, 'branch', 'copy', 'main~1');

  const feature = gitAt(path, 'rev-parse', 'feature');

  const copied = await panel.git.action(folder, {
    action: { kind: 'cherry-pick', commits: [feature], onto: 'copy' },
    override: false,
  });

  expect(copied).toMatchObject({ outcome: 'done' });
  expect(gitAt(path, 'log', '-1', '--format=%s %an', 'copy')).toBe('Feature two Owner');
});

test("a merge that would conflict on a branch that isn't checked out says to check it out", async () => {
  const { path, panel } = await parted(true);

  const preview = await panel.git.preview(
    { folder: path },
    { kind: 'merge', branch: 'feature', into: 'main' },
  );

  expect(preview.refused).toBe(
    'It stops on conflicts in shared.txt. Check out main to resolve them.',
  );
});

test('a rewrite reorders and squashes the branch, and the preview warns when pushed commits change', async () => {
  const { root, path, panel } = await parted(false);
  const folder = { folder: path };
  const base = gitAt(path, 'merge-base', 'main', 'feature');
  const [two = '', one = ''] = gitAt(path, 'rev-list', 'main..feature').split('\n');

  gitAt(root, 'init', '-q', '--bare', join(root, 'origin.git'));
  gitAt(path, 'remote', 'add', 'origin', join(root, 'origin.git'));
  gitAt(path, 'push', '-q', '-u', 'origin', 'feature');

  const action: GitAction = {
    kind: 'rewrite',
    base,
    steps: [
      { commit: two, step: 'pick' },
      { commit: one, step: 'fixup' },
    ],
  };

  const preview = await panel.git.preview(folder, action);

  expect(preview.lost).toEqual([
    '2 pushed commits get new ids, so origin/feature will need a push with force.',
  ]);
  expect(await panel.confirmed(path, action)).toMatchObject({ outcome: 'done' });
  expect(gitAt(path, 'log', '--format=%s', `${base}..feature`)).toBe('Feature two');
  expect(gitAt(path, 'show', '--format=', '--name-only', 'feature').split('\n').toSorted()).toEqual(
    ['feature.txt', 'other.txt'],
  );
});

test('a rebase refused for changed tracked files offers to stash them around it, and puts them back', async () => {
  const { path, panel } = await parted(false);
  const folder = { folder: path };

  await writeIn(path, 'feature.txt', 'local edit\n');

  const refused = await panel.git.preview(folder, { kind: 'rebase', onto: 'main' });

  expect(refused.refused).toBe('Commit or discard the changes to tracked files first.');
  expect(refused.alternatives).toEqual([
    { label: 'Stash, rebase, restore', action: { kind: 'rebase', onto: 'main', autostash: true } },
  ]);

  const [{ action }] = refused.alternatives;
  const preview = await panel.git.preview(folder, action);

  expect(preview.refused).toBeUndefined();
  expect(preview.details).toEqual([
    'Your changes to tracked files are stashed first and put back after.',
  ]);

  const done = await panel.git.action(folder, { action, override: false });

  expect(done).toMatchObject({ outcome: 'done', message: 'Rebased feature onto main.' });
  expect(await Bun.file(join(path, 'feature.txt')).text()).toBe('local edit\n');
  expect(gitAt(path, 'merge-base', '--is-ancestor', 'main', 'HEAD')).toBe('');
  expect(gitAt(path, 'stash', 'list')).toBe('');
});

test('changes that conflict when put back after the rebase stay conflicted, kept in the stash, and the rebase still undoes', async () => {
  const { path, panel } = await parted(false);
  const folder = { folder: path };

  await writeIn(path, 'shared.txt', 'local edit\n');

  const done = await panel.git.action(folder, {
    action: { kind: 'rebase', onto: 'main', autostash: true },
    override: false,
  });

  expect(done).toMatchObject({
    outcome: 'done',
    message:
      "Rebased feature onto main. Putting your changes back conflicted in shared.txt; they're kept in the stash.",
  });
  expect(gitAt(path, 'stash', 'list')).toContain('autostash');
  expect((await panel.git.status(folder)).unstaged).toContainEqual(
    expect.objectContaining({ path: 'shared.txt', change: 'conflicted' }),
  );
  expect(done.outcome === 'done' && done.undo).toBeTruthy();
});
