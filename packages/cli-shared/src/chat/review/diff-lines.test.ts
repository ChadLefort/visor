import { expect, test } from 'bun:test';

import { commentOn, diffLines, isCommented } from './diff-lines';

const PATCH = [
  'diff --git a/src/login.ts b/src/login.ts',
  '--- a/src/login.ts',
  '+++ b/src/login.ts',
  '@@ -4,4 +4,5 @@ const before = 1;',
  ' const keep = 1;',
  '--- counted;',
  '-const gone = 2;',
  '+++ counted;',
  '+const come = 2;',
  '+const more = 3;',
  ' const end = 4;',
  String.raw`\ No newline at end of file`,
  '@@ -20 +21 @@',
  '-old();',
  '+fresh();',
  '',
].join('\n');

const PLACE = { scope: 'working', path: 'src/login.ts' };
const lines = diffLines(PATCH);

test('numbers the lines of every hunk on the side they are on', () => {
  expect(lines.map(({ old, new: line }) => [old, line])).toEqual([
    [4, 4],
    [5, undefined],
    [6, undefined],
    [undefined, 5],
    [undefined, 6],
    [undefined, 7],
    [7, 8],
    [20, undefined],
    [undefined, 21],
  ]);
});

test('a comment on added lines quotes the new file, whichever end was picked first', () => {
  const on = commentOn(lines.slice(3, 7), lines, PLACE);

  expect(on).toMatchObject({
    ...PLACE,
    line: 5,
    endLine: 8,
    text: '++ counted;\nconst come = 2;\nconst more = 3;\nconst end = 4;\n',
  });
  expect(on?.oldSide).toBeUndefined();
  expect(on && lines.filter((line) => isCommented(line, [on]))).toEqual(lines.slice(3, 7));
});

test('a comment on removed lines quotes the old file', () => {
  const on = commentOn(lines.slice(1, 3), lines, PLACE);

  expect(on).toMatchObject({ line: 5, endLine: 6, oldSide: 'working' });
  expect(on && lines.filter((line) => isCommented(line, [on]))).toEqual(lines.slice(1, 3));
});

test('refuses lines from both sides, and lines the diff leaves out', () => {
  expect(commentOn(lines.slice(2, 4), lines, PLACE)).toBeUndefined();
  expect(commentOn(lines.slice(5, 9), lines, PLACE)).toBeUndefined();
  expect(commentOn([], lines, PLACE)).toBeUndefined();
});
