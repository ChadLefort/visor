import { expect, test } from 'bun:test';

import { greeting } from './greeting';
import cases from './greeting.fixtures.json';

test.each(cases)('greets $hour:00 day $weekday roll $roll as "$text"', ({ text, ...input }) => {
  expect(greeting(input)).toBe(text);
});
