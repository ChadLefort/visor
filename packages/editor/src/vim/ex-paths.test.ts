import { expect, test } from 'bun:test';

import { completeEdit } from './ex-paths';

const FILES = ['src/app.ts', 'src/apple.ts', 'src/lib/util.ts', 'README.md'];

test('Tab finishes as much of a path as the files agree on', () => {
  expect(completeEdit('e READ', FILES)).toBe('e README.md');
  expect(completeEdit('e src/l', FILES)).toBe('e src/lib/util.ts');
  expect(completeEdit('edit src/ap', FILES)).toBe('edit src/app');
  expect(completeEdit('e ', FILES)).toBe('e ');
});

test('with nothing to finish it stays as typed, and only `:e` is its to answer', () => {
  expect(completeEdit('e nope', FILES)).toBe('e nope');
  expect(completeEdit('w', FILES)).toBeUndefined();
  expect(completeEdit('echo src', FILES)).toBeUndefined();
});
