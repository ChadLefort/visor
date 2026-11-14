import type { ProviderUsageBanked } from '@visor/shared/models/provider-usage';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTH_DAYS = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

const percentage = new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 });

export const formatPercent = (value: number) => percentage.format(value);

// A window's name without "limit", and Copilot's long allowance name cut to what it is.
export const windowLabel = (label: string) =>
  label === 'Organization included AI credits'
    ? 'AI credits'
    : label.replace(/ (limit|window)$/i, '');

const formatUsageDate = (value: string | null) => {
  const match = /^(\d{2})-(\d{2}) (\d{1,2}):(\d{2}) ([AP]M)$/.exec(value ?? '');

  if (!match) return undefined;

  const monthIndex = Number(match[1]) - 1;
  const month = MONTHS[monthIndex];
  const maximumDay = MONTH_DAYS[monthIndex] ?? 0;
  const day = Number(match[2]);
  const hour = Number(match[3]);
  const minute = Number(match[4]);

  if (!month || day < 1 || day > maximumDay || hour < 1 || hour > 12 || minute > 59)
    return undefined;

  return `${month} ${day}, ${hour}:${match[4]} ${match[5]}`;
};

export const formatUsageReset = (value: string | null) => {
  const date = formatUsageDate(value);

  return date ? `↻ ${date}` : 'Reset time unavailable';
};

export const bankedLabel = ({ count, expiresLabel }: ProviderUsageBanked) => {
  const expires = formatUsageDate(expiresLabel);

  return `↻ ${count} banked ${count === 1 ? 'reset' : 'resets'}${expires ? ` · expires ${expires}` : ''}`;
};

// Extra usage is monthly paid credits; providers report no reset time, but they renew on the 1st.
export const limitReset = (
  limit: { label: string; resetLabel: string | null },
  now = new Date(),
) =>
  limit.label === 'Extra usage' && limit.resetLabel === null
    ? `↻ ${MONTHS[(now.getMonth() + 1) % 12]} 1`
    : formatUsageReset(limit.resetLabel);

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
