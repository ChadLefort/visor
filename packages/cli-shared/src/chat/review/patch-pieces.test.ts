import { expect, test } from 'bun:test';

import { diffLines } from './diff-lines';
import { patchPieces } from './patch-pieces';

const PATCH = [
  '--- a/src/login.ts',
  '+++ b/src/login.ts',
  '@@ -4,3 +4,4 @@ const before = 1;',
  ' const keep = 1;',
  '-const gone = 2;',
  '+const come = 2;',
  '+const more = 3;',
  ' const end = 4;',
  '@@ -20 +21 @@',
  '-old();',
  '+fresh();',
  String.raw`\ No newline at end of file`,
  '',
].join('\n');

const lines = diffLines(PATCH);
const cut = (after: number[]) => patchPieces({ path: 'src/login.ts', patch: PATCH, lines, after });

const numbers = (patch: string) =>
  diffLines(patch).map(({ old, new: line, text }) => [old, line, text]);

test('a patch nothing comes between stays as it is', () => {
  expect(cut([])).toEqual([{ start: 0, end: 7, patch: PATCH }]);
  expect(cut([6])).toEqual([{ start: 0, end: 7, patch: PATCH }]);
});

test('its pieces hold every line once, with the numbers it had', () => {
  const pieces = cut([1, 1, 5]);

  expect(pieces.map(({ start, end }) => [start, end])).toEqual([
    [0, 2],
    [2, 6],
    [6, 7],
  ]);
  expect(pieces.flatMap(({ patch }) => numbers(patch))).toEqual(numbers(PATCH));
  expect(pieces.at(-1)?.patch).toContain('No newline at end of file');
});
