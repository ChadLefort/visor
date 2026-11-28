import { expect, test } from 'bun:test';

import type { CodeComment } from '@visor/shared/code/comments';
import { memoryStorage } from '@visor/testing/memory-storage.fixture';

import { clearSentReview, reviewDraftOf } from '~/web/shared/review/draft';
import { readViewed, review, saveViewed } from '~/web/shared/review/store';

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
  saveViewed(Array.from({ length: 2001 }, (_item, index) => `f${index}`));

  expect(readViewed()).toHaveLength(2000);
  expect(readViewed()[0]).toBe('f1');
});
