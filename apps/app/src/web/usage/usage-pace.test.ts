import { expect, it } from 'bun:test';

import { limitFullAt } from './usage-pace';
import cases from './usage-pace.fixtures.json';

it.each(cases)('a limit that $name', ({ limit, now, fullAt }) => {
  expect(limitFullAt(limit, Date.parse(now))).toBe(fullAt ? Date.parse(fullAt) : undefined);
});
