import { expect, test } from 'bun:test';

import { newPasswordProblem } from './owner-password';
import cases from './owner-password.fixtures.json';

test.each(cases)('takes a new password by its length: $name', ({ length, accepted }) => {
  expect(newPasswordProblem('a'.repeat(length))).toBe(
    accepted ? undefined : 'Enter 12 to 128 characters.',
  );
});
