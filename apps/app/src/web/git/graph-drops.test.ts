import { expect, test } from 'bun:test';

import type { GitGraphRow } from '@visor/shared/git';

import { fixtureStatus } from './git-backend.fixture';
import { joinCommit, pillDrop, reorderCommit } from './graph-drops';

const row = (id: string, own: boolean): GitGraphRow => ({
  id,
  short: id.slice(0, 7),
  parents: [],
  subject: id,
  author: { name: 'Chell', email: '' },
  date: '2026-11-22T00:00:00.000Z',
  pills: [],
  lane: 0,
  color: 'blue',
  segments: [],
  hidden: 0,
  own,
  dim: false,
});

// Newest first, as the graph draws them: c is the branch's newest commit, a its oldest.
const rows = [row('c', true), row('b', true), row('a', true), row('main', false)];
const status = fixtureStatus({ forkPoint: 'main' });

const order = (action: ReturnType<typeof reorderCommit>) =>
  action?.steps.map(({ commit, step }) => `${commit}:${step}`);

test("dragging the newest commit below the oldest makes it the branch's first, onto the fork point", () => {
  const action = reorderCommit(rows, status, 'c', 'a', 'after');

  expect(action?.base).toBe('main');
  expect(order(action)).toEqual(['c:pick', 'a:pick', 'b:pick']);
});

test('dropping a commit on another squashes it into that one, whatever lies between', () => {
  expect(order(joinCommit(rows, status, 'c', 'a', 'squash'))).toEqual([
    'a:pick',
    'c:squash',
    'b:pick',
  ]);
});

test("a commit that is not one of the branch's own takes no rewrite", () => {
  expect(reorderCommit(rows, status, 'c', 'main', 'before')).toBeUndefined();
});

test('a branch dropped on a remote branch pushes it to that remote', () => {
  const runs: unknown[] = [];

  pillDrop(
    { kind: 'remote', name: 'origin/main' },
    { type: 'branch', name: 'TEST-431' },
    fixtureStatus({ remotes: ['upstream', 'origin'] }),
    { run: async (action) => void runs.push(action), choose: () => {} },
  );

  expect(runs).toEqual([{ kind: 'push', branch: 'TEST-431', remote: 'origin', force: false }]);
});

test("rebase is offered only for the checked-out branch, since it's the one a rebase moves", () => {
  const titles: string[][] = [];

  const actions = {
    run: async () => {},
    choose: ({ options }: { options: { label: string }[] }) =>
      void titles.push(options.map(({ label }) => label)),
  };

  const status = fixtureStatus({ branch: 'TEST-431' });

  pillDrop({ kind: 'branch', name: 'main' }, { type: 'branch', name: 'TEST-431' }, status, actions);
  pillDrop({ kind: 'branch', name: 'main' }, { type: 'branch', name: 'TEST-433' }, status, actions);

  expect(titles.map((labels) => labels.some((label) => label.startsWith('Rebase')))).toEqual([
    true,
    false,
  ]);
});
