import { expect, it } from 'bun:test';

import { bankedLabel } from './usage-labels';

it('banked resets say how many and when the next one expires', () => {
  expect(bankedLabel({ count: 2, expiresLabel: '11-14 3:05 PM' })).toBe(
    '↻ 2 banked resets · expires Nov 14, 3:05 PM',
  );
  expect(bankedLabel({ count: 1, expiresLabel: null })).toBe('↻ 1 banked reset');
  expect(bankedLabel({ count: 1, expiresLabel: 'soon' })).toBe('↻ 1 banked reset');
});
