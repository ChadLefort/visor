import { expect, it } from 'bun:test';

import { cacheHitRate, formatCost } from './session-usage-format';

const usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0, models: [] };

it('keeps cost to the cent', () => {
  expect(formatCost(0)).toBe('$0.00');
  expect(formatCost(0.004)).toBe('<$0.01');
  expect(formatCost(1234.5)).toBe('$1,234.50');
});

it('rates the cache by what came back out of everything sent', () => {
  expect(cacheHitRate(usage)).toBeUndefined();
  expect(cacheHitRate({ ...usage, input: 2, cacheRead: 970, cacheWrite: 28 })).toBe(97);
});
