import { expect, it } from 'bun:test';

import { contextColor, usageColor } from './color';

it('matches Visor context thresholds before rounding the displayed percentage', () => {
  expect(contextColor(0)).toBe('var(--teal)');
  expect(contextColor(65)).toBe('var(--teal)');
  expect(contextColor(65.01)).toBe('var(--yellow)');
  expect(contextColor(85)).toBe('var(--yellow)');
  expect(contextColor(85.01)).toBe('var(--red)');
  expect(contextColor(100)).toBe('var(--red)');
  expect(contextColor(null)).toBe('var(--text)');
  expect(contextColor(Number.NaN)).toBe('var(--text)');
});

it('matches Visor account usage thresholds independently of context', () => {
  expect(usageColor(0)).toBe('var(--teal)');
  expect(usageColor(50)).toBe('var(--teal)');
  expect(usageColor(50.01)).toBe('var(--yellow)');
  expect(usageColor(75)).toBe('var(--yellow)');
  expect(usageColor(75.01)).toBe('var(--red)');
  expect(usageColor(120)).toBe('var(--red)');
  expect(usageColor(null)).toBe('var(--text)');
  expect(usageColor(Number.POSITIVE_INFINITY)).toBe('var(--text)');
});
