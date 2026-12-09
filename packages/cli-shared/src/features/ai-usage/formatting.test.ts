import { describe, expect, it } from 'bun:test';

import { currentColors } from '@visor/cli-shared/theme/colors';

import { getUsageColor, resetOf } from './formatting';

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

describe('resetOf', () => {
  // Reset times print in local time, so each one is made in local time too.
  const evening = new Date(2024, 0, 15, 21, 30);

  it('reads Unix milliseconds and ISO strings alike, as a label and a timestamp', () => {
    const reset = { resetLabel: '01-15 9:30 PM', resetAt: evening.toISOString() };

    expect(resetOf(evening.getTime())).toEqual(reset);
    expect(resetOf(evening.toISOString())).toEqual(reset);
  });

  it('prints midnight and noon as 12', () => {
    expect(resetOf(new Date(2024, 5, 3, 0, 15).getTime()).resetLabel).toBe('06-03 12:15 AM');
    expect(resetOf(new Date(2024, 11, 25, 12, 5).getTime()).resetLabel).toBe('12-25 12:05 PM');
  });

  it('gives neither for no date or one it cannot read', () => {
    for (const raw of [null, undefined, 'null', 'N/A', '', 'not-a-date']) {
      expect(resetOf(raw)).toEqual({ resetLabel: null, resetAt: null });
    }
  });
});
