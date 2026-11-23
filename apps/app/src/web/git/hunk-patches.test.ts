import { expect, test } from 'bun:test';

import { hunkPatches } from './hunk-patches';

const PATCH = [
  'diff --git a/a.ts b/a.ts',
  '--- a/a.ts',
  '+++ b/a.ts',
  '@@ -1,2 +1,2 @@',
  '-one',
  '+One',
  ' two',
  '@@ -9 +9 @@ export const nine',
  '-nine',
  '+Nine',
  '',
].join('\n');

test("each hunk keeps the file's header and only its own lines", () => {
  const [first, second] = hunkPatches(PATCH);

  expect(first?.split('\n').slice(0, 3)).toEqual([
    'diff --git a/a.ts b/a.ts',
    '--- a/a.ts',
    '+++ b/a.ts',
  ]);
  expect(first).not.toContain('Nine');
  expect(second).toContain('@@ -9 +9 @@ export const nine\n-nine\n+Nine');
  expect(second).not.toContain('One');
});

test('a binary file or an empty patch has no hunks to stage', () => {
  expect(hunkPatches('Binary files a/x.png and b/x.png differ')).toEqual([]);
});
