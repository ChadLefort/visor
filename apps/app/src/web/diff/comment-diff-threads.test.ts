import { expect, test } from 'bun:test';

import { parsePatchFiles } from '@pierre/diffs';
import type { SentCard } from '@visor/editor/host';
import type { DiffScope } from '@visor/shared/types';

import { placeComments, shownLine } from './comment-diff-threads';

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

test('a card goes on the last of its lines the diff shows, if it shows any', () => {
  const [file] = PATCH_FILES();

  expect(shownLine(file, 'new', 2, 2)).toBe(2);
  expect(shownLine(file, 'new', 2, 40)).toBe(3);
  expect(shownLine(file, 'new', 40, 41)).toBeUndefined();
  expect(shownLine(undefined, 'new', 2, 2)).toBeUndefined();
});

const sent = (id: string, line: number, oldSide?: DiffScope): SentCard => ({
  comment: {
    id,
    path: 'src/app.ts',
    line,
    text: 'const b = 2;',
    note: 'Why?',
    sentTo: 'Fix it',
    ...(oldSide ? { oldSide } : {}),
  },
  thread: { replies: [] },
});

test("an old side's comment goes only in the comparison it was written in", () => {
  const cards = {
    sent: [sent('new', 2), sent('here', 2, 'working'), sent('elsewhere', 2, 'branch')],
    agent: [],
  };

  const { sent: placed } = placeComments({ files: PATCH_FILES(), scope: 'working' }, cards);

  expect(placed.map(({ card, spot }) => [card.comment.id, spot])).toEqual([
    ['new', { file: 'src/app.ts', side: 'new', line: 2 }],
    ['here', { file: 'src/app.ts', side: 'old', line: 2 }],
  ]);
});
