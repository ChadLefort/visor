import { expect, test } from 'bun:test';

import { reachableStatuses } from './reachable';

const review = ['Code Review', 'Ready for QA'];

test('keeps only the statuses a transition reaches, in the order given', () => {
  const transitions = [{ status: 'QA Passed' }, { status: 'Code Review' }, { status: 'In QA' }];

  expect(reachableStatuses(review, 'In Progress', transitions)).toEqual(['Code Review']);
  expect(reachableStatuses(['In QA', 'QA Passed'], 'In Progress', transitions)).toEqual([
    'In QA',
    'QA Passed',
  ]);
});

test('leaves out the status the issue is in, even when a transition loops back to it', () => {
  expect(reachableStatuses(['In QA', 'QA Passed'], 'In QA', [{ status: 'In QA' }])).toEqual([]);
});

test('gives nothing when no transition leads into the statuses', () => {
  expect(reachableStatuses(review, 'In Progress', [{ status: 'Done' }])).toEqual([]);
  expect(reachableStatuses(review, 'In Progress', [])).toEqual([]);
});

test('without transitions yet, offers every status but its own', () => {
  expect(reachableStatuses(['In QA', 'QA Passed'], 'In QA')).toEqual(['QA Passed']);
  expect(reachableStatuses(review, 'In Progress')).toEqual(review);
});
