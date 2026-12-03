import { expect, test } from 'bun:test';

import { pullIconStage, pullStage } from './github-stage';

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
