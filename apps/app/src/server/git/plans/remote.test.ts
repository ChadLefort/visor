import { afterEach, beforeAll, expect, test } from 'bun:test';
import { join } from 'node:path';

import type { GitAction } from '@visor/shared/git';

import { installPushHook } from '@/server/workspaces/push-hook';

import { commitIn, gitAt, gitPanel, IDENTITY, makeRepo, removeRepos } from '../repo.fixture';

beforeAll(() => {
  Object.assign(process.env, IDENTITY);
});

afterEach(removeRepos);

// A checkout of origin's main, and another clone that pushes to origin behind its back.
const withOrigin = async () => {
  const { root, path } = await makeRepo();
  const origin = join(root, 'origin.git');
  const other = join(root, 'other');

  gitAt(root, 'init', '-q', '--bare', '-b', 'main', origin);
  gitAt(path, 'remote', 'add', 'origin', origin);
  gitAt(path, 'push', '-q', '-u', 'origin', 'main');
  gitAt(path, 'remote', 'set-head', 'origin', 'main');
  gitAt(root, 'clone', '-q', origin, other);

  return { root, path, other, panel: gitPanel(join(root, 'passes')) };
};

test('pull fast-forwards, and offers rebase or merge once both sides have moved', async () => {
  const { path, other, panel } = await withOrigin();
  const folder = { folder: path };

  await commitIn(other, 'From elsewhere', { 'elsewhere.txt': 'x\n' });
  gitAt(other, 'push', '-q');

  const preview = await panel.git.preview(folder, { kind: 'pull' });

  expect(preview).toMatchObject({ summary: 'Fast-forward main by 1 commit from origin/main' });
  expect(preview.details[0]).toEndWith('From elsewhere');
  expect(
    await panel.git.action(folder, { action: { kind: 'pull' }, override: false }),
  ).toMatchObject({ outcome: 'done' });
  expect(gitAt(path, 'log', '-1', '--format=%s')).toBe('From elsewhere');

  await commitIn(other, 'More from elsewhere', { 'more.txt': 'x\n' });
  gitAt(other, 'push', '-q');
  await commitIn(path, 'Mine', { 'mine.txt': 'x\n' });

  const diverged = await panel.git.preview(folder, { kind: 'pull' });

  expect(diverged.refused).toContain('have both moved on');
  expect(diverged.alternatives).toEqual([
    { label: 'Rebase onto upstream', action: { kind: 'rebase', onto: 'origin/main' } },
    { label: 'Merge upstream', action: { kind: 'merge', branch: 'origin/main', into: 'main' } },
  ]);
});

test("the owner's push of the default branch from a Visor worktree names its commits and goes through", async () => {
  const { root, path, panel } = await withOrigin();
  const worktree = join(root, 'worktree');

  gitAt(path, 'worktree', 'add', '-q', '-b', 'TEST-1-fix', worktree);
  await installPushHook(worktree, join(root, 'passes'));
  gitAt(path, 'switch', '-q', '--detach');
  gitAt(worktree, 'switch', '-q', 'main');
  await commitIn(worktree, 'Ship it', { 'ship.txt': 'x\n' });

  // Git as an agent runs it, without a pass, is still refused.
  expect(() => gitAt(worktree, 'push', 'origin', 'main')).toThrow(
    'Visor never pushes the default branch',
  );

  const action: GitAction = { kind: 'push', branch: 'main', remote: 'origin', force: false };
  const preview = await panel.git.preview({ folder: worktree }, action);

  expect(preview.summary).toBe('Push main to origin: 1 commit goes up, to the default branch');
  expect(preview.details).toEqual([`${gitAt(worktree, 'rev-parse', '--short', 'HEAD')} Ship it`]);
  expect(preview.confirm).toBeString();
  expect(await panel.git.action({ folder: worktree }, { action, override: false })).toMatchObject({
    outcome: 'refused',
    reason: 'confirm',
  });
  expect(await panel.confirmed(worktree, action)).toMatchObject({ outcome: 'done' });
  expect(gitAt(worktree, 'rev-parse', 'origin/main')).toBe(gitAt(worktree, 'rev-parse', 'main'));
});

test('a push the remote has moved past offers force, which says what goes and uses a lease', async () => {
  const { path, other, panel } = await withOrigin();
  const folder = { folder: path };

  gitAt(path, 'switch', '-q', '-c', 'topic');
  await commitIn(path, 'Topic', { 'topic.txt': 'x\n' });
  gitAt(path, 'push', '-q', '-u', 'origin', 'topic');
  gitAt(other, 'fetch', '-q');
  gitAt(other, 'switch', '-q', 'topic');
  await commitIn(other, 'Theirs', { 'theirs.txt': 'x\n' });
  gitAt(other, 'push', '-q');
  gitAt(path, 'fetch', '-q');
  gitAt(path, 'commit', '-q', '--amend', '-m', 'Topic, reworded');

  const plain: Extract<GitAction, { kind: 'push' }> = {
    kind: 'push',
    branch: 'topic',
    remote: 'origin',
    force: false,
  };

  const refused = await panel.git.preview(folder, plain);

  expect(refused.refused).toContain('origin/topic has 2 commits this branch doesn');
  expect(refused.alternatives[0]).toMatchObject({
    label: 'Push with force',
    action: { force: true },
  });

  const forced = await panel.git.preview(folder, { ...plain, force: true });

  expect(forced.lost.map((line) => line.slice(8))).toEqual([
    'Theirs, only on origin',
    'Topic, only on origin',
  ]);
  expect(await panel.confirmed(path, { ...plain, force: true })).toMatchObject({ outcome: 'done' });
  expect(gitAt(path, 'ls-remote', 'origin', 'refs/heads/topic')).toStartWith(
    gitAt(path, 'rev-parse', 'topic'),
  );
});
