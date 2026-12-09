import { expect, test } from 'bun:test';

import type { GithubPull } from './github';
import { pullIconStage, pullStage, pullStanding, withStanding } from './github-stage';

type Facts = Pick<GithubPull, 'state' | 'draft' | 'review' | 'checks' | 'mergeable'>;

const facts = (fields: Partial<Facts> = {}): Facts => ({
  state: 'open',
  draft: false,
  review: 'approved',
  checks: 'passed',
  mergeable: 'mergeable',
  ...fields,
});

test('a pull request reads in GitHub’s colors', () => {
  expect(pullStage({ state: 'open', draft: true })).toBe('new');
  expect(pullStage({ state: 'open', draft: false, review: 'required' })).toBe('review');
  expect(pullStage({ state: 'open', draft: false })).toBe('review');
  expect(pullStage({ state: 'open', draft: false, review: 'changes' })).toBe('changes');
  expect(pullStage({ state: 'open', draft: false, review: 'approved' })).toBe('approved');
  expect(pullStage({ state: 'merged', draft: false })).toBe('merged');
  expect(pullStage({ state: 'closed', draft: false })).toBe('stopped');
});

test('the state icon shows an open pull request blocked by conflicts, whatever its review', () => {
  const open = { state: 'open', draft: false } as const;

  for (const review of ['approved', 'required', 'none', 'changes'] as const) {
    expect(pullIconStage({ ...open, review, mergeable: 'conflicting' })).toBe('stopped');
  }

  expect(pullIconStage({ ...open, review: 'approved', mergeable: 'unknown' })).toBe('approved');
  expect(pullIconStage({ ...open, review: 'approved', mergeable: 'mergeable' })).toBe('approved');
  expect(pullIconStage({ ...open, draft: true, mergeable: 'conflicting' })).toBe('new');
  expect(pullIconStage({ state: 'merged', draft: false, mergeable: 'conflicting' })).toBe('merged');
  expect(pullStage({ ...open, review: 'approved', mergeable: 'conflicting' })).toBe('approved');
});

test('an own pull request needs attention, waits, is ready, is a draft or is closed', () => {
  expect(
    [
      facts({ review: 'changes', checks: 'failed' }),
      facts({ checks: 'failed' }),
      facts({ mergeable: 'conflicting' }),
      facts(),
      facts({ review: 'required' }),
      facts({ review: 'none' }),
      facts({ checks: 'running' }),
      facts({ mergeable: 'unknown' }),
      facts({ draft: true, review: 'changes' }),
      facts({ state: 'merged' }),
    ].map(pullStanding),
  ).toEqual([
    'attention',
    'attention',
    'attention',
    'ready',
    'waiting',
    'waiting',
    'waiting',
    'waiting',
    'draft',
    'closed',
  ]);
});

test('a review request is ready unless its checks fail or it conflicts, whatever its review', () => {
  expect(
    [
      facts({ review: 'changes', checks: 'running' }),
      facts({ draft: true, mergeable: 'unknown' }),
      facts({ checks: 'failed' }),
      facts({ mergeable: 'conflicting' }),
      facts({ state: 'closed' }),
    ].map((pull) => withStanding(pull).reviewStanding),
  ).toEqual(['ready', 'ready', 'attention', 'attention', 'closed']);
});
