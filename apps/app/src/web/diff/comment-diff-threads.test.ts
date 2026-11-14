import { expect, test } from 'bun:test';

import { parsePatchFiles } from '@pierre/diffs';

import { shownLine } from './comment-diff-threads';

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

test('a card goes on the last of its lines the diff shows, if it shows any', () => {
  const [file] = parsePatchFiles(PATCH, { throwOnError: true }).flatMap((item) => item.files);

  expect(shownLine(file, 'new', 2, 2)).toBe(2);
  expect(shownLine(file, 'new', 2, 40)).toBe(3);
  expect(shownLine(file, 'new', 40, 41)).toBeUndefined();
  expect(shownLine(undefined, 'new', 2, 2)).toBeUndefined();
});
