import { expect, test } from 'bun:test';

import { memberRule, ownWorktree, withheldTools } from './access';

const worktree = '/worktrees/run-w1';
const reads = { block: expect.any(String) };

test('a review council only reads, whatever the member', () => {
  for (const role of ['worker', 'reviewer', 'apply'] as const) {
    expect(memberRule('review', { role })).toEqual(reads);
    expect(memberRule('review', { role, worktree })).toEqual(reads);
  }

  expect(memberRule('review', undefined)).toEqual(reads);
});

test("a council that makes changes gives a worker its worktree, Apply the stage's rules", () => {
  expect(memberRule('changes', { role: 'worker', worktree })).toEqual({ worktree });
  expect(memberRule('changes', { role: 'apply' })).toBeUndefined();
  expect(memberRule('changes', { role: 'apply', worktree })).toBeUndefined();
  // A worker whose worktree couldn't be made, a reviewer, or a member the run doesn't list, reads.
  expect(memberRule('changes', { role: 'worker' })).toEqual(reads);
  expect(memberRule('changes', { role: 'reviewer', worktree })).toEqual(reads);
  expect(memberRule('changes', undefined)).toEqual(reads);
});

test('a member that only reads goes without file tools, and none starts agents or chats', () => {
  const starting = ['delegate', 'start_chat', 'cron_save', 'cron_run'];

  expect(withheldTools({ block: 'Reads.' })).toEqual(['edit', 'write', ...starting]);
  expect(withheldTools({ worktree })).toEqual(starting);
  expect(withheldTools(undefined)).toEqual(starting);
  expect(ownWorktree({ worktree })).toBe(worktree);
  expect(ownWorktree({ block: 'Reads.' })).toBeUndefined();
});
