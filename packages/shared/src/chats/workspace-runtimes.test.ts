import { expect, test } from 'bun:test';

import { offeredRuntimes } from './workspace-runtimes';

test('a ticket offers a VM unless devvm is known to be missing', () => {
  expect(offeredRuntimes(true)).toEqual(['project', 'host', 'vm']);
  expect(offeredRuntimes(undefined)).toEqual(['project', 'host', 'vm']);
  expect(offeredRuntimes(false)).toEqual(['project', 'host']);
});
