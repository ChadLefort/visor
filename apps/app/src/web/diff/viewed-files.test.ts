import { expect, test } from 'bun:test';

import type { FileDiffMetadata } from '@pierre/diffs';

import { fileFingerprint, isTestFile } from './viewed-files';

test('tests and specs are recognized by name or directory', () => {
  expect(
    [
      'src/web/diff/review.test.ts',
      'app/models/user.spec.rb',
      'e2e/checkout.ts',
      'packages/api/__tests__/auth.ts',
      'pkg/server_test.go',
      'src/web/diff/review.ts',
      'src/latest/index.ts',
    ].map(isTestFile),
  ).toEqual([true, true, true, true, true, false, false]);
});

test('a viewed mark follows the change, not just the file name', () => {
  const file = (additions: string[], ids?: [string, string]) =>
    ({
      name: 'src/a.ts',
      additionLines: additions,
      deletionLines: [],
      ...(ids ? { prevObjectId: ids[0], newObjectId: ids[1] } : {}),
    }) as unknown as FileDiffMetadata;

  expect(fileFingerprint(file(['a']))).toBe(fileFingerprint(file(['a'])));
  expect(fileFingerprint(file(['a']))).not.toBe(fileFingerprint(file(['b'])));
  expect(fileFingerprint(file(['a'], ['111', '222']))).toBe('src/a.ts:111..222');
});
