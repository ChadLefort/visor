import { expect, test } from 'bun:test';

import { mergeFact } from './merge-fact';

const NOW = Date.parse('2026-10-20T15:00:00Z');
const open = { state: 'open', base: 'main', mergeable: 'unknown' } as const;

test('an open pull request says where conflicts stand', () => {
  expect(mergeFact(open, {}, NOW)).toEqual({
    state: 'open',
    text: 'Checking for conflicts with the base branch',
  });
  expect(mergeFact({ ...open, mergeable: 'conflicting' }, {}, NOW)).toEqual({
    state: 'open',
    text: 'Conflicts with the base branch',
    conflicting: true,
  });
  expect(mergeFact({ ...open, mergeable: 'mergeable' }, {}, NOW)).not.toHaveProperty('conflicting');
});

test('a merged pull request says who merged it, when and its merge commit', () => {
  const fact = mergeFact(
    { ...open, state: 'merged' },
    { merged: { at: '2026-10-20T12:00:00Z', by: 'ana', commit: 'b1c2d3e4'.repeat(5) } },
    NOW,
  );

  expect(fact.state).toBe('merged');
  expect(fact.text).toMatch(/^Merged into main by ana, .*3.* ago$/);
  expect(fact.commit).toBe('b1c2d3e');
});

test('a merged pull request without the details GitHub sometimes leaves out still says merged', () => {
  expect(mergeFact({ ...open, state: 'merged' }, { merged: {} }, NOW)).toEqual({
    state: 'merged',
    text: 'Merged into main',
    commit: undefined,
  });
});

test('a pull request closed without merging says so, never that it checks for conflicts', () => {
  expect(mergeFact({ ...open, state: 'closed' }, {}, NOW)).toEqual({
    state: 'closed',
    text: 'Closed without merging',
  });
  expect(
    mergeFact({ ...open, state: 'closed' }, { closedAt: '2026-10-20T14:00:00Z' }, NOW).text,
  ).toMatch(/^Closed without merging, .*1.* ago$/);
});
