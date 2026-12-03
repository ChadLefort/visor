import { expect, it } from 'bun:test';

import { entryCount } from './memory-words';

it('counts entries in words', () => {
  expect([0, 1, 12].map(entryCount)).toEqual(['No entries', '1 entry', '12 entries']);
});
