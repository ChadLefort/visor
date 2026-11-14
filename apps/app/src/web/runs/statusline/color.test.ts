import { expect, it } from 'bun:test';

import { contextColor, contextPercent, usageColor } from './color';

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

it('keeps missing context neutral and clamps only the visual percentage', () => {
  expect(contextPercent({ tokens: null, window: 100, estimated: false })).toBeNull();
  expect(contextPercent({ tokens: 10, window: null, estimated: true })).toBeNull();
  expect(contextPercent({ tokens: 10, window: 0, estimated: true })).toBeNull();
  expect(contextPercent({ tokens: Number.NaN, window: 100, estimated: true })).toBeNull();
  expect(contextPercent({ tokens: 0, window: 100, estimated: false })).toBe(0);
  expect(contextPercent({ tokens: 86, window: 100, estimated: true })).toBe(86);
  expect(contextPercent({ tokens: 120, window: 100, estimated: false })).toBe(100);
});
