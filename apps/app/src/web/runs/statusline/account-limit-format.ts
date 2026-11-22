import { limitResetText, usageResetDate } from '@visor/shared/models/usage-labels';

const percentage = new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 });

export const formatPercent = (value: number) => percentage.format(value);

export const formatUsageReset = (value: string | null) => {
  const date = usageResetDate(value);

  return date ? `↻ ${date}` : 'Reset time unavailable';
};

export const limitReset = (limit: Parameters<typeof limitResetText>[0], now = new Date()) =>
  limitResetText(limit, now) ?? 'Reset time unavailable';

export const usageUpdatedLabel = (observedAt: string | null, now = Date.now()) => {
  const observed =
    observedAt !== null && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(observedAt)
      ? Date.parse(observedAt)
      : Number.NaN;

  if (!Number.isFinite(observed) || !Number.isFinite(now)) return 'Update time unavailable';

  const seconds = Math.max(0, Math.floor((now - observed) / 1000));

  if (seconds < 10) return 'Updated just now';

  if (seconds < 60) return `Updated ${seconds}s ago`;

  if (seconds < 3600) return `Updated ${Math.floor(seconds / 60)}m ago`;

  if (seconds < 86400) return `Updated ${Math.floor(seconds / 3600)}h ago`;

  return `Updated ${Math.floor(seconds / 86400)}d ago`;
};
