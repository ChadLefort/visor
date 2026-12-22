import { expect, test } from 'bun:test';

import { isTestFile } from './viewed-files';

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
