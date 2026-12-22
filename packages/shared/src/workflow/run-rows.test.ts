import { expect, test } from 'bun:test';

import { runsUnfolded } from './run-rows';

test('runs show while one waits or is open, until the owner says otherwise', () => {
  const runs = [{ key: 'tests' }, { key: 'fixtures' }];

  expect(runsUnfolded({ waiting: false, runs, open: '' })).toBe(false);
  expect(runsUnfolded({ waiting: true, runs, open: '' })).toBe(true);
  expect(runsUnfolded({ waiting: false, runs, open: 'fixtures' })).toBe(true);
  expect(runsUnfolded({ chosen: false, waiting: true, runs, open: 'tests' })).toBe(false);
  expect(runsUnfolded({ chosen: true, waiting: false, runs, open: '' })).toBe(true);
});
