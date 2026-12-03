import { expect, test } from 'bun:test';

import { applyReviewerPicks } from './reviewer-selection';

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
