import { describe, expect, it } from 'bun:test';

import type { ProviderResult, UsageLimit } from '@visor/cli-shared/features/ai-usage/types';
import { currentColors } from '@visor/cli-shared/theme/colors';
import { getAiUsageKeyAction } from '@visor/cli-shared/views/ai-usage/ai-usage-keyboard';
import { getProviderStatusMessage } from '@visor/cli-shared/views/ai-usage/provider-status';
import { usageColumns } from '@visor/cli-shared/views/ai-usage/ProviderUsage';
import {
  getVisibleUsageLimits,
  hasHiddenUsageLimits,
  resetLabel,
  usageNotes,
  usagePeak,
} from '@visor/cli-shared/views/ai-usage/usage-limits';
import { windowLabel } from '@visor/shared/models/usage-labels';

const createResult = (family: ProviderResult['family']): ProviderResult => ({
  id: family,
  family,
  name: family,
  status: 'success',
  limits: [
    { label: '5-hour limit', kind: 'window', percentage: 20, resetLabel: null, resetAt: null },
    { label: 'Weekly limit', kind: 'window', percentage: 30, resetLabel: null, resetAt: null },
    { label: 'Monthly limit', kind: 'window', percentage: 40, resetLabel: null, resetAt: null },
  ],
});

const spark = (label: string) => ({
  label: `GPT-5.3-Codex-Spark ${label}`,
  kind: 'model' as const,
  model: 'GPT-5.3-Codex-Spark',
  percentage: 0,
  resetLabel: null,
  resetAt: null,
});

describe('AI usage limit visibility', () => {
  it("hides Codex's model windows until expanded", () => {
    const result = createResult('openai-codex');

    result.limits = [
      { label: '5-hour limit', kind: 'window', percentage: 20, resetLabel: null, resetAt: null },
      spark('5-hour limit'),
      spark('Weekly limit'),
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
      {
        label: 'Fable Weekly limit',
        kind: 'model',
        model: 'Fable',
        percentage: 63,
        resetLabel: null,
        resetAt: null,
      },
    ];

    expect(getVisibleUsageLimits(result, false)).toEqual(result.limits);
    expect(windowLabel('Fable Weekly limit')).toBe('Fable Weekly');
    expect(usageNotes(result)).toEqual([]);
  });
});

const limit = (
  label: string,
  percentage: number | null,
  resetLabel: string | null = null,
  kind: UsageLimit['kind'] = 'window',
) => ({ label, kind, percentage, resetLabel, resetAt: null });

describe('AI usage labels', () => {
  it("names windows as the app's Usage page does", () => {
    expect(windowLabel('5-hour limit')).toBe('5-hour');
    expect(windowLabel('Extra usage')).toBe('Extra usage');
  });

  it('reads a reset as a date, and extra usage as the next 1st', () => {
    expect(resetLabel(limit('Weekly limit', 40, '11-13 7:00 PM'))).toBe('↻ Nov 13, 7:00 PM');
    expect(resetLabel(limit('Extra usage', 6, null, 'extra'), new Date(2026, 10, 7))).toBe(
      '↻ Dec 1',
    );
    expect(resetLabel(limit('Weekly limit', 40, 'soon'))).toBe('');
  });

  it('notes banked resets, and limits kept after a failed re-check with how old they are', () => {
    const withDetail = (detail: string): ProviderResult => ({
      ...createResult('openai-codex'),
      detail,
    });

    const banked = {
      ...createResult('openai-codex'),
      banked: { count: 1, expiresLabel: '12-01 4:48 PM' },
    };

    const now = Date.parse('2026-11-24T12:05:00.000Z');

    expect(usageNotes(banked)).toEqual([
      { stale: false, text: '↻ 1 banked reset · expires Dec 1, 4:48 PM' },
    ]);
    expect(usageNotes({ ...banked, staleObservedAt: '2026-11-24T12:00:00.000Z' }, now)).toEqual([
      { stale: true, text: 'Couldn’t refresh, showing limits from 5 min ago' },
      { stale: false, text: '↻ 1 banked reset · expires Dec 1, 4:48 PM' },
    ]);
    expect(
      usageNotes(
        { ...withDetail('Anthropic rate limited'), staleObservedAt: '2026-11-24T12:00:00.000Z' },
        now,
      ),
    ).toEqual([
      { stale: true, text: 'Couldn’t refresh, showing limits from 5 min ago' },
      { stale: false, text: 'Anthropic rate limited' },
    ]);
    expect(usageNotes(withDetail('Weekly limit'))).toEqual([]);
  });

  it('ranks providers and windows by what runs out first', () => {
    const result = createResult('anthropic');

    expect(usagePeak(result)).toBe(40);
    expect(usagePeak({ ...result, status: 'error' })).toBe(-1);
  });
});

describe('usageColumns', () => {
  const withResets = (family: ProviderResult['family']): ProviderResult => {
    const result = createResult(family);

    return {
      ...result,
      limits: result.limits.map((item) => ({ ...item, resetLabel: '11-13 12:00 PM' })),
    };
  };

  const results = [withResets('anthropic'), withResets('openai-codex')];

  it('sizes the window columns to the pane without splitting providers', () => {
    const wide = usageColumns(results, 190, false);
    const medium = usageColumns(results, 110, false);
    const narrow = usageColumns(results, 58, false);

    expect(wide.bar).toBe(medium.bar);
    expect(narrow.bar).toBeLessThan(medium.bar);
    expect(narrow.width).toBeLessThanOrEqual(58);
  });
});

describe('provider status', () => {
  it.each<[Partial<ProviderResult>, string]>([
    [{ status: 'not-configured' }, 'Not configured'],
    [{ status: 'error' }, 'Error: Unknown error'],
    [{ status: 'error', errorMessage: 'No token' }, 'Error: No token'],
    [{ detail: 'Ready', limits: [] }, 'Ready'],
    [{ limits: [] }, 'Active'],
  ])('reads %j as %s', (overrides, text) => {
    expect(
      getProviderStatusMessage(currentColors(), { ...createResult('openai-codex'), ...overrides }),
    ).toMatchObject({ text });
  });

  it('says nothing once there are limits to show', () => {
    expect(getProviderStatusMessage(currentColors(), createResult('openai-codex'))).toBeNull();
  });
});

it('refresh waits while usage is loading, but the other keys still work', () => {
  expect(getAiUsageKeyAction('r', true)).toBeNull();
  expect(getAiUsageKeyAction('r', false)).toBe('refresh');
  expect(getAiUsageKeyAction('m', true)).toBe('toggle-more');
});
