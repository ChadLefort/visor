import { describe, expect, it } from 'bun:test';

import {
  resolveRestoreIndex,
  restoreIndex,
  restoreValue,
} from '@visor/cli-shared/navigation/navigation-restore';

const items = [
  { label: 'Alpha', value: 'a' },
  { label: 'Bravo', value: 'b' },
  { label: 'Charlie', value: 'c' },
];

describe('resolveRestoreIndex', () => {
  it('resolves index-based restore directly', () => {
    expect(resolveRestoreIndex(items, restoreIndex(1))).toBe(1);
  });

  it('clamps out-of-range indices', () => {
    expect(resolveRestoreIndex(items, restoreIndex(99))).toBe(2);
    expect(resolveRestoreIndex(items, restoreIndex(-5))).toBe(0);
  });

  it('resolves value-based restore against the full list', () => {
    expect(resolveRestoreIndex(items, restoreValue('c'))).toBe(2);
  });

  it('falls back to zero when the value is missing', () => {
    expect(resolveRestoreIndex(items, restoreValue('missing'))).toBe(0);
  });

  it('falls back to zero when there are no items', () => {
    expect(resolveRestoreIndex([], restoreValue('c'))).toBe(0);
  });
});
