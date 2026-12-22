import { expect, it } from 'bun:test';

import { besideOrder } from './beside-checkout';

it('takes turns at going first, so neither checkout always runs on the warmer machine', () => {
  expect(besideOrder(['main', 'here'], 3)).toEqual([
    'main',
    'here',
    'here',
    'main',
    'main',
    'here',
  ]);
});
