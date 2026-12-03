import { describe, expect, it } from 'bun:test';

import { relativeTime } from '@visor/cli-shared/features/github/relative-time';

describe('relativeTime', () => {
  const now = Date.now();

  const ago = (ms: number) => new Date(now - ms).toISOString();

  it('returns empty string for empty input', () => {
    expect(relativeTime('')).toBe('');
  });

  it('returns "just now" for times less than 60 seconds ago', () => {
    expect(relativeTime(ago(30_000))).toBe('just now');
    expect(relativeTime(ago(0))).toBe('just now');
  });

  it('returns "just now" for future timestamps', () => {
    const future = new Date(now + 60_000).toISOString();

    expect(relativeTime(future)).toBe('just now');
  });

  it('returns minutes for times between 1-59 minutes ago', () => {
    expect(relativeTime(ago(60_000))).toBe('1m ago');
    expect(relativeTime(ago(5 * 60_000))).toBe('5m ago');
    expect(relativeTime(ago(59 * 60_000))).toBe('59m ago');
  });

  it('returns hours for times between 1-23 hours ago', () => {
    expect(relativeTime(ago(60 * 60_000))).toBe('1h ago');
    expect(relativeTime(ago(12 * 60 * 60_000))).toBe('12h ago');
    expect(relativeTime(ago(23 * 60 * 60_000))).toBe('23h ago');
  });

  it('returns days for times between 1-6 days ago', () => {
    expect(relativeTime(ago(24 * 60 * 60_000))).toBe('1d ago');
    expect(relativeTime(ago(6 * 24 * 60 * 60_000))).toBe('6d ago');
  });

  it('returns weeks for times between 1-4 weeks ago', () => {
    expect(relativeTime(ago(7 * 24 * 60 * 60_000))).toBe('1w ago');
    expect(relativeTime(ago(28 * 24 * 60 * 60_000))).toBe('4w ago');
  });

  it('returns months for times over 30 days ago', () => {
    expect(relativeTime(ago(60 * 24 * 60 * 60_000))).toBe('2mo ago');
    expect(relativeTime(ago(365 * 24 * 60 * 60_000))).toBe('12mo ago');
  });
});
