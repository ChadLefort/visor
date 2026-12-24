import { expect, test } from 'bun:test';

import type { CodeComment } from '@visor/shared/code/comments';
import { memoryStorage } from '@visor/testing/memory-storage.fixture';

import { clearSentReview, reviewDraftOf } from '~/web/shared/review/draft';
import { readViewed, review, saveViewedMark } from '~/web/shared/review/store';

const saved = memoryStorage();

const comment: CodeComment = {
  id: 'c1',
  scope: 'branch',
  path: 'src/app.ts',

  line: 3,
  endLine: 3,
  text: 'const c = 4;',
  note: 'Why four?',
};

const drafts = () => JSON.parse(saved.get('visor:review:state') ?? '').state.drafts;

test('sending all of a draft leaves nothing kept, and another ticket’s draft stays', async () => {
  saved.set(
    'visor:review:state',
    JSON.stringify({
      state: {
        viewed: [],
        drafts: {
          'PROJ-7': { note: 'Looks close', comments: [comment], head: 'abc123' },
          'PROJ-8': { note: 'Later', comments: [] },
        },
      },
      version: 1,
    }),
  );
  await review.rehydrate();

  expect(reviewDraftOf('PROJ-7')).toEqual({
    note: 'Looks close',
    comments: [comment],
    head: 'abc123',
  });

  clearSentReview('PROJ-7', [comment], 'Looks close');
  expect(reviewDraftOf('PROJ-7')).toEqual({ note: '', comments: [] });
  expect(drafts()).toEqual({ 'PROJ-8': { note: 'Later', comments: [] } });
});

test('only the latest viewed marks are kept', () => {
  review.setState({ viewed: Array.from({ length: 2000 }, (_item, index) => `f${index}`) });
  saveViewedMark('f2000', true);

  expect(readViewed()).toHaveLength(2000);
  expect(readViewed()[0]).toBe('f1');
});

test('a viewed mark keeps the ones another window made since', () => {
  saveViewedMark('here', true);
  saved.set(
    'visor:review:state',
    JSON.stringify({ state: { viewed: ['here', 'there'], drafts: {} }, version: 1 }),
  );

  expect(saveViewedMark('later', true)).toEqual(['here', 'there', 'later']);
  expect(readViewed()).toEqual(['here', 'there', 'later']);
});
