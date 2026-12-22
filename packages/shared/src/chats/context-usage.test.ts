import { expect, it } from 'bun:test';

import { contextPercent } from './context-usage';

it('keeps missing context neutral and clamps only the visual percentage', () => {
  expect(contextPercent({ tokens: null, window: 100, estimated: false })).toBeNull();
  expect(contextPercent({ tokens: 10, window: null, estimated: true })).toBeNull();
  expect(contextPercent({ tokens: 10, window: 0, estimated: true })).toBeNull();
  expect(contextPercent({ tokens: Number.NaN, window: 100, estimated: true })).toBeNull();
  expect(contextPercent({ tokens: 0, window: 100, estimated: false })).toBe(0);
  expect(contextPercent({ tokens: 86, window: 100, estimated: true })).toBe(86);
  expect(contextPercent({ tokens: 120, window: 100, estimated: false })).toBe(100);
});
