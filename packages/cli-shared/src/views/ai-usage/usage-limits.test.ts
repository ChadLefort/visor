import { describe, expect, it } from 'bun:test';

import type { ProviderResult } from '@visor/cli-shared/features/ai-usage/types';
import { usageColumns } from '@visor/cli-shared/views/ai-usage/ProviderUsage';
import {
  getVisibleUsageLimits,
  hasHiddenUsageLimits,
  mostUsedFirst,
  resetLabel,
  usageNote,
  usagePeak,
  windowLabel,
} from '@visor/cli-shared/views/ai-usage/usage-limits';

const createResult = (family: ProviderResult['family']): ProviderResult => ({
  id: family,
  family,
  name: family,
  status: 'success',
  limits: [
    { label: '5-hour limit', percentage: 20, resetAt: null },
    { label: 'Weekly limit', percentage: 30, resetAt: null },
    { label: 'Monthly limit', percentage: 40, resetAt: null },
  ],
});

describe('AI usage limit visibility', () => {
  it('hides Codex Spark usage until expanded', () => {
    const result = createResult('codex');

    result.limits = [
      { label: '5-hour limit', percentage: 20, resetAt: null },
      { label: 'GPT-5.3-Codex-Spark 5-hour limit', percentage: 0, resetAt: null },
      { label: 'GPT-5.3-Codex-Spark Weekly limit', percentage: 0, resetAt: null },
    ];

    expect(getVisibleUsageLimits(result, false).map((limit) => limit.label)).toEqual([
      '5-hour limit',
    ]);
    expect(getVisibleUsageLimits(result, true)).toEqual(result.limits);
    expect(hasHiddenUsageLimits([result])).toBe(true);
  });

  it('does not hide monthly usage', () => {
    const result = createResult('anthropic');

    expect(getVisibleUsageLimits(result, false)).toEqual(result.limits);
    expect(hasHiddenUsageLimits([result])).toBe(false);
  });

  it("shows Claude Code's Fable window with the rest, and adds no note without banked resets", () => {
    const result = createResult('anthropic');

    result.limits = [
      ...result.limits,
      { label: 'Fable Weekly limit', percentage: 63, resetAt: null },
    ];

    expect(getVisibleUsageLimits(result, false)).toEqual(result.limits);
    expect(windowLabel('Fable Weekly limit')).toBe('Fable Weekly');
    expect(usageNote(result)).toBeUndefined();
  });
});

const limit = (label: string, percentage: number | null, resetAt: string | null = null) => ({
  label,
  percentage,
  resetAt,
});

describe('AI usage labels', () => {
  it("names windows as the app's Usage page does", () => {
    expect(windowLabel('5-hour limit')).toBe('5-hour');
    expect(windowLabel('Organization included AI credits')).toBe('AI credits');
    expect(windowLabel('Extra usage')).toBe('Extra usage');
  });

  it('reads a reset as a date, and extra usage as the next 1st', () => {
    expect(resetLabel(limit('Weekly limit', 40, '11-13 7:00 PM'))).toBe('↻ Nov 13, 7:00 PM');
    expect(resetLabel(limit('Extra usage', 6), new Date(2026, 10, 7))).toBe('↻ Dec 1');
    expect(resetLabel(limit('Weekly limit', 40, 'soon'))).toBe('');
  });

  it('notes banked resets and readings kept from cache', () => {
    const withDetail = (detail: string): ProviderResult => ({ ...createResult('codex'), detail });

    expect(usageNote(withDetail('Banked: 1 (expires 12-01 4:48 PM)'))).toEqual({
      stale: false,
      text: '↻ 1 banked reset · expires Dec 1, 4:48 PM',
    });
    expect(usageNote(withDetail('Cached 5m ago · Anthropic rate limited'))).toEqual({
      stale: true,
      text: 'Usage may be out of date · Cached 5m ago · Anthropic rate limited',
    });
    expect(usageNote(withDetail('1,990 / 12,000'))).toEqual({
      stale: false,
      inline: true,
      text: '1,990 of 12,000 used',
    });
    expect(usageNote(withDetail('Weekly limit'))).toBeUndefined();
  });

  it('ranks providers and windows by what runs out first', () => {
    const result = createResult('anthropic');

    expect(usagePeak(result)).toBe(40);
    expect(usagePeak({ ...result, status: 'error' })).toBe(-1);
    expect(
      [limit('A', 10), limit('B', null), limit('C', 70)]
        .toSorted(mostUsedFirst)
        .map((item) => item.label),
    ).toEqual(['C', 'A', 'B']);
  });
});

describe('usageColumns', () => {
  const withResets = (family: ProviderResult['family']): ProviderResult => {
    const result = createResult(family);

    return {
      ...result,
      limits: result.limits.map((item) => ({ ...item, resetAt: '11-13 12:00 PM' })),
    };
  };

  const results = [withResets('anthropic'), withResets('codex')];

  it('sizes the window columns to the pane without splitting providers', () => {
    const wide = usageColumns(results, 190, false);
    const medium = usageColumns(results, 110, false);
    const narrow = usageColumns(results, 58, false);

    expect(wide.bar).toBe(medium.bar);
    expect(wide.space).toBe(190);
    expect(narrow.bar).toBeLessThan(medium.bar);
    expect(narrow.width).toBeLessThanOrEqual(58);
  });
});
