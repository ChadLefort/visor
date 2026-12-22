import { expect, test } from 'bun:test';

import { parsePatchFiles } from '@pierre/diffs';
import type { SentCard } from '@visor/shared/comment-threads/threads';
import type { DiffScope } from '@visor/shared/git/diff-scopes';

import { placeComments } from './comment-diff-threads';

const PATCH = [
  'diff --git a/src/app.ts b/src/app.ts',
  '--- a/src/app.ts',
  '+++ b/src/app.ts',
  '@@ -1,3 +1,3 @@',
  ' const a = 1;',
  '-const b = 2;',
  '+const b = 3;',
  ' const c = 4;',
  '',
].join('\n');

const PATCH_FILES = () =>
  parsePatchFiles(PATCH, { throwOnError: true }).flatMap((item) => item.files);

const sent = (id: string, line: number, more: Partial<SentCard['comment']> = {}): SentCard => ({
  comment: {
    id,
    path: 'src/app.ts',
    line,
    text: 'const b = 2;',
    note: 'Why?',
    sentTo: 'Fix it',
    ...more,
  },
  thread: { replies: [] },
});

const spots = (scope: DiffScope, cards: SentCard[]) =>
  placeComments({ files: PATCH_FILES(), scope }, { sent: cards, agent: [] }).sent.map(
    ({ card, spot }) => [card.comment.id, spot],
  );

test('a card goes on the last of its lines the diff shows, if it shows any', () => {
  expect(
    spots('working', [
      sent('one', 2),
      sent('wide', 2, { endLine: 40 }),
      sent('beyond', 40, { endLine: 41 }),
      sent('elsewhere', 2, { path: 'src/other.ts' }),
    ]),
  ).toEqual([
    ['one', { file: 'src/app.ts', side: 'new', line: 2 }],
    ['wide', { file: 'src/app.ts', side: 'new', line: 3 }],
  ]);
});

test("an old side's comment goes only in the comparison it was written in", () => {
  const cards = [
    sent('new', 2),
    sent('here', 2, { oldSide: 'working' }),
    sent('elsewhere', 2, { oldSide: 'branch' }),
  ];

  expect(spots('working', cards)).toEqual([
    ['new', { file: 'src/app.ts', side: 'new', line: 2 }],
    ['here', { file: 'src/app.ts', side: 'old', line: 2 }],
  ]);
});
