import { expect, test } from 'bun:test';

import { initialsOf } from './initials';
import cases from './initials.fixtures.json';

test.each(cases)('$name has the initials "$initials"', ({ name, initials }) => {
  expect(initialsOf(name)).toBe(initials);
});
