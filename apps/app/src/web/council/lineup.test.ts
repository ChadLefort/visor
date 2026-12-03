import { expect, it } from 'bun:test';

import type { CouncilLineup } from '@visor/shared/agents/council';

import {
  addApply,
  addSlot,
  canAddSlot,
  changeApply,
  changeSlot,
  copiesLimit,
  editProblem,
  removeApply,
  removeSlot,
  startLabel,
} from './lineup';

const lineup: CouncilLineup = {
  mode: 'review',
  workers: [
    {
      id: 'w1',
      agent: 'Reviewer',
      model: { provider: 'openai-codex', modelId: 'gpt-6-sol', thinkingLevel: 'high' },
      count: 2,
    },
  ],
  reviewers: [{ id: 'r1', agent: 'Reviewer', count: 1 }],
  digest: true,
};

it('adds a general helper under a fresh id, and keeps one slot in each role', () => {
  const added = addSlot(lineup, 'workers');

  expect(added.workers.at(-1)).toEqual({ id: 'w2', count: 1 });
  expect(removeSlot(added, 'workers', 'w1').workers.map((slot) => slot.id)).toEqual(['w2']);
  expect(removeSlot(lineup, 'reviewers', 'r1')).toBe(lineup);
});

it('counts copies against the role limit', () => {
  const full = changeSlot(lineup, 'workers', 'w1', { count: 8 });

  expect(canAddSlot(full, 'workers')).toBe(false);
  expect(copiesLimit(addSlot(lineup, 'workers'), 'workers', 'w2')).toBe(6);
  expect(startLabel(lineup)).toBe('Start 2 workers');
  expect(startLabel(changeSlot(lineup, 'workers', 'w1', { count: 1 }))).toBe('Start 1 worker');
});

it('drops what the owner cleared, so a general helper on the default model has no keys for them', () => {
  const cleared = changeSlot(lineup, 'workers', 'w1', {
    agent: undefined,
    model: undefined,
    focus: '',
  });

  expect(cleared.workers[0]).toEqual({ id: 'w1', count: 2 });
});

it('says why an edit cannot be saved in the schema words', () => {
  expect(editProblem({ id: 'p1', request: 'Review the branch', lineup })).toBeUndefined();
  expect(editProblem({ id: 'p1', request: '  ', lineup })).toBe('Say what the council works on.');
});

it('adds, changes and removes the Apply agent of a council that makes changes', () => {
  const changes: CouncilLineup = { ...lineup, mode: 'changes' };
  const added = addApply(changes);

  expect(added.apply).toEqual({ id: 'apply', count: 1 });
  expect(changeApply(added, { agent: 'Reviewer' }).apply).toEqual({
    id: 'apply',
    count: 1,
    agent: 'Reviewer',
  });
  expect(changeApply(changes, { agent: 'Reviewer' })).toBe(changes);
  expect(removeApply(added)).toEqual(changes);
  expect(
    editProblem({ id: 'p', request: 'x', lineup: { ...lineup, apply: { id: 'apply', count: 1 } } }),
  ).toBe('Only a council that makes changes applies them.');
});
