import { expect, it } from 'bun:test';

import type { CouncilMember } from '@visor/shared/agents/council';

import { changedWorkers } from './council-run';

const member = (change: Partial<CouncilMember>): CouncilMember => ({
  role: 'worker',
  number: 1,
  slot: 'w1',
  state: 'waiting',
  ...change,
});

it('offers only workers that changed something', () => {
  const members = [
    member({ number: 1, diff: { added: 1, removed: 0, files: 1 } }),
    member({ number: 2, diff: { added: 0, removed: 0, files: 0 } }),
    member({ role: 'reviewer', diff: { added: 3, removed: 0, files: 1 } }),
  ];

  expect(changedWorkers({ members }).map(({ number }) => number)).toEqual([1]);
});
