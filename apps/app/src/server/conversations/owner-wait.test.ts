import { expect, test } from 'bun:test';

import { ownerWaitWords } from './owner-wait';

test('a split, a council on its card and one to pick from each wait on the owner, until the work is done', () => {
  const waits = [
    { splitParts: 1 },
    { proposedCouncil: 'co-review' },
    { undecidedCouncil: 'co-review' },
    {},
  ];

  expect(waits.map((wait) => ownerWaitWords({ status: 'waiting', ...wait }))).toEqual([
    'Proposed a split into 1 part, waiting for you to start it.',
    'Proposed the co-review council, waiting for you to start it.',
    'The co-review council waits for you to pick what to apply.',
    undefined,
  ]);
  expect(waits.map((wait) => ownerWaitWords({ status: 'completed', ...wait }))).toEqual([
    undefined,
    undefined,
    undefined,
    undefined,
  ]);
});
