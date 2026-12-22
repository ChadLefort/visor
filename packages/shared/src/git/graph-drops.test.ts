import { expect, test } from 'bun:test';

import type { GitAction, GitGraphRow, GitStatus } from './git';
import { GIT_ROUTES } from './git';
import fixtures from './git.fixtures.json';
import { joinDrops, pillDrops, reorderCommit, rowDrops } from './graph-drops';

const fixtureStatus = (changes: Partial<GitStatus> = {}): GitStatus => ({
  ...GIT_ROUTES.status.answer.parse(fixtures.status),
  ...changes,
});

const row = (id: string, own: boolean): GitGraphRow => ({
  id,
  short: id.slice(0, 7),
  parents: [],
  subject: id,
  author: { name: 'Chell', email: '', avatar: null, tone: 'blue' },
  date: '2026-11-22T00:00:00.000Z',
  pills: [],
  lane: 0,
  color: 'blue',
  segments: [],
  hidden: 0,
  own,
  dim: false,
});

const rows = [row('c', true), row('b', true), row('a', true), row('main', false)];
const status = fixtureStatus({ forkPoint: 'main' });

const order = (action?: GitAction) =>
  action?.kind === 'rewrite' ? action.steps.map(({ commit, step }) => `${commit}:${step}`) : [];

test("dragging the newest commit below the oldest makes it the branch's first, onto the fork point", () => {
  const action = reorderCommit(rows, status, 'c', 'a', 'after');

  expect(action?.base).toBe('main');
  expect(order(action)).toEqual(['c:pick', 'a:pick', 'b:pick']);
});

test('dropping a commit on another squashes or fixes it into that one, whatever lies between', () => {
  expect(joinDrops(rows, status, 'c', 'a').map(({ action }) => order(action))).toEqual([
    ['a:pick', 'c:squash', 'b:pick'],
    ['a:pick', 'c:fixup', 'b:pick'],
  ]);
});

test("a commit that is not one of the branch's own takes no rewrite", () => {
  expect(reorderCommit(rows, status, 'c', 'main', 'before')).toBeUndefined();
});

test('a branch dropped on a remote branch pushes it to that remote', () => {
  expect(
    pillDrops(
      { kind: 'remote', name: 'origin/main' },
      { type: 'branch', name: 'TEST-431' },
      fixtureStatus({ remotes: ['upstream', 'origin'] }),
    ).map(({ action }) => action),
  ).toEqual([{ kind: 'push', branch: 'TEST-431', remote: 'origin', force: false }]);
});

test("rebase is offered only for the checked-out branch, since it's the one a rebase moves", () => {
  const status = fixtureStatus({ branch: 'TEST-431' });
  const main = { kind: 'branch', name: 'main' } as const;

  const rebases = (name: string) =>
    pillDrops(main, { type: 'branch', name }, status).some(
      ({ action }) => action.kind === 'rebase',
    );

  expect([rebases('TEST-431'), rebases('TEST-433')]).toEqual([true, false]);
});

test('a tag, or a branch dropped on itself, takes no drop', () => {
  const dragged = { type: 'branch', name: 'main' } as const;

  expect(pillDrops({ kind: 'tag', name: 'v2.4.0' }, dragged, status)).toEqual([]);
  expect(pillDrops({ kind: 'branch', name: 'main' }, dragged, status)).toEqual([]);
});

test("a row dropped on a row with a branch offers what its branch would on that branch's label", () => {
  const status = fixtureStatus({ branch: 'TEST-431' });
  const mine = { ...row('c', true), pills: [{ kind: 'branch', name: 'TEST-431' }] } as GitGraphRow;
  const main = { ...row('main', false), pills: [{ kind: 'branch', name: 'main' }] } as GitGraphRow;
  const drop = rowDrops(mine, main, status);

  expect(drop.title).toBe('TEST-431 onto main');
  expect(drop.options.map(({ action }) => action.kind)).toEqual([
    'rebase',
    'merge',
    'fast-forward',
  ]);
});

test('a row with no branch drops its commit on a branch row as a cherry-pick, and no row takes a drop onto a row with no branch', () => {
  const main = { ...row('main', false), pills: [{ kind: 'branch', name: 'main' }] } as GitGraphRow;

  expect(rowDrops(row('b', true), main, status).options.map(({ action }) => action)).toEqual([
    { kind: 'cherry-pick', commits: ['b'], onto: 'main' },
  ]);
  expect(rowDrops(main, row('b', true), status).options).toEqual([]);
});
