import { expect, test } from 'bun:test';

import { dayPart } from './greeting';
import cases from './greeting.fixtures.json';

test.each(cases)('greets $hour:00 as $part', ({ hour, part }) => {
  expect(dayPart(hour)).toBe(part);
});
