import { isIsoInstant } from '../wire';
import type { ProviderUsageBanked, ProviderUsageLimitKind } from './provider-usage';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTH_DAYS = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

export const windowLabel = (label: string) => label.replace(/ (limit|window)$/i, '');

export const usageResetDate = (value: string | null) => {
  const match = /^(\d{2})-(\d{2}) (\d{1,2}):(\d{2}) ([AP]M)$/.exec(value ?? '');

  if (!match) return undefined;

  const monthIndex = Number(match[1]) - 1;
  const month = MONTHS[monthIndex];
  const maximumDay = MONTH_DAYS[monthIndex] ?? 0;
  const day = Number(match[2]);
  const hour = Number(match[3]);
  const minute = Number(match[4]);

  if (!month || day < 1 || day > maximumDay || hour < 1 || hour > 12 || minute > 59) {
    return undefined;
  }

  return `${month} ${day}, ${hour}:${match[4]} ${match[5]}`;
};

/**
 * When a limit resets, like `↻ Nov 7, 5:00 AM`. Extra usage is monthly paid credits that providers
 * give no reset for, but it renews on the 1st. Nothing when it isn't known.
 */
export const limitResetText = (
  limit: { kind: ProviderUsageLimitKind; resetLabel: string | null },
  now = new Date(),
) => {
  const date = usageResetDate(limit.resetLabel);

  if (date) return `↻ ${date}`;

  return limit.kind === 'extra' ? `↻ ${MONTHS[(now.getMonth() + 1) % 12]} 1` : undefined;
};

export const bankedLabel = ({ count, expiresLabel }: ProviderUsageBanked) => {
  const expires = usageResetDate(expiresLabel);

  return `↻ ${count} banked ${count === 1 ? 'reset' : 'resets'}${expires ? ` · expires ${expires}` : ''}`;
};

const ageText = (minutes: number) => {
  if (minutes < 60) return `${minutes} min ago`;

  const hours = Math.floor(minutes / 60);

  if (hours < 24) return `${hours} hr ago`;

  const days = Math.floor(hours / 24);

  return days === 1 ? '1 day ago' : `${days} days ago`;
};

/** What a stale reading says: that a re-check failed, and how old the limits shown are when known. */
export const usageStaleLabel = (observedAt: string | null | undefined, now = Date.now()) => {
  const observed = observedAt && isIsoInstant(observedAt) ? Date.parse(observedAt) : Number.NaN;

  if (!Number.isFinite(observed) || !Number.isFinite(now)) {
    return 'Couldn’t refresh, showing older limits';
  }

  const minutes = Math.max(1, Math.floor((now - observed) / 60_000));

  return `Couldn’t refresh, showing limits from ${ageText(minutes)}`;
};

const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });

export const formatTokens = (tokens: number) => compact.format(tokens);
