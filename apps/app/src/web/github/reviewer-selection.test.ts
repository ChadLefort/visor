import { expect, test } from 'bun:test';

import { applyReviewerPicks, reviewerSelection } from './reviewer-selection';

test('requested people stay selectable while authors, teams and completed reviewers are excluded', () => {
  const { chosen, taken } = reviewerSelection(
    [
      { login: 'requested', state: 'requested' },
      { login: 'approved', state: 'approved' },
      { login: 'changes', state: 'changes' },
      { login: 'commented', state: 'commented' },
      { login: 'review-team', team: 'review-team', state: 'requested' },
      { login: 'completed-team', team: 'completed-team', state: 'approved' },
    ],
    'author',
  );

  expect(chosen).toEqual(new Set(['requested']));
  expect(taken).toEqual(
    new Set(['author', 'approved', 'changes', 'commented', 'review-team', 'completed-team']),
  );
});

test('empty reviewers still exclude the author', () => {
  expect(reviewerSelection([], 'author')).toEqual({
    chosen: new Set(),
    taken: new Set(['author']),
  });
});

test('asking a past reviewer again puts them back to owing a review where they stand', () => {
  expect(
    applyReviewerPicks(
      [
        { login: 'ada', state: 'approved', avatar: 'ada.png' },
        { login: 'grace', state: 'requested' },
      ],
      [
        { change: { action: 'request', login: 'ada' } },
        { change: { action: 'request', login: 'linus' }, avatar: 'linus.png' },
        { change: { action: 'remove', login: 'grace' } },
      ],
    ),
  ).toEqual([
    { login: 'ada', state: 'requested', avatar: 'ada.png' },
    { login: 'linus', state: 'requested', avatar: 'linus.png' },
  ]);
});
