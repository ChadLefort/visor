import { describe, expect, it } from 'bun:test';

import { currentColors } from '@visor/cli-shared/theme/colors';

import { formatResetDate, getUsageColor } from './formatting';

describe('getUsageColor', () => {
  const hex = currentColors();

  it('turns from success to warn at 50 percent and to error at 80', () => {
    expect(getUsageColor(hex, null)).toBe(hex.muted);
    expect(getUsageColor(hex, 0)).toBe(hex.success);
    expect(getUsageColor(hex, 49)).toBe(hex.success);
    expect(getUsageColor(hex, 50)).toBe(hex.warn);
    expect(getUsageColor(hex, 79)).toBe(hex.warn);
    expect(getUsageColor(hex, 80)).toBe(hex.error);
    expect(getUsageColor(hex, 100)).toBe(hex.error);
  });
});

describe('formatResetDate', () => {
  // Reset times print in local time, so each one is made in local time too.
  const evening = new Date(2024, 0, 15, 21, 30);

  it('reads Unix seconds, Unix milliseconds and ISO strings alike', () => {
    expect(formatResetDate(evening.getTime() / 1000)).toBe('01-15 9:30 PM');
    expect(formatResetDate(evening.getTime())).toBe('01-15 9:30 PM');
    expect(formatResetDate(evening.toISOString())).toBe('01-15 9:30 PM');
  });

  it('prints midnight and noon as 12', () => {
    expect(formatResetDate(new Date(2024, 5, 3, 0, 15).toISOString())).toBe('06-03 12:15 AM');
    expect(formatResetDate(new Date(2024, 11, 25, 12, 5).toISOString())).toBe('12-25 12:05 PM');
  });

  it('returns null for no date or one it cannot read', () => {
    for (const raw of [null, 'null', 'N/A', '', 'not-a-date'])
      expect(formatResetDate(raw)).toBeNull();
  });
});
