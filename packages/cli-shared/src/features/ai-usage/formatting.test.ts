import { describe, expect, it } from 'bun:test';

import { currentColors } from '@visor/cli-shared/theme/colors';

import { getUsageColor, resetAtOf } from './formatting';

describe('getUsageColor', () => {
  const hex = currentColors();

  it('turns from success to warn past 50 percent and to error past 75, as the app does', () => {
    expect(getUsageColor(hex, null)).toBe(hex.muted);
    expect(getUsageColor(hex, 0)).toBe(hex.success);
    expect(getUsageColor(hex, 50)).toBe(hex.success);
    expect(getUsageColor(hex, 51)).toBe(hex.warn);
    expect(getUsageColor(hex, 75)).toBe(hex.warn);
    expect(getUsageColor(hex, 76)).toBe(hex.error);
    expect(getUsageColor(hex, 100)).toBe(hex.error);
  });
});

describe('resetAtOf', () => {
  it('reads Unix milliseconds and ISO strings alike', () => {
    const at = '2024-01-15T21:30:00.000Z';

    expect(resetAtOf(Date.parse(at))).toBe(at);
    expect(resetAtOf('2024-01-15T21:30:00Z')).toBe(at);
  });

  it('gives nothing for no date or one it cannot read', () => {
    for (const raw of [null, undefined, 'null', 'N/A', '', 'not-a-date']) {
      expect(resetAtOf(raw)).toBeNull();
    }
  });
});
