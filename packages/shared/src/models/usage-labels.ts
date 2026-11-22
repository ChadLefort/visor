import type { ProviderUsageBanked, ProviderUsageLimitKind } from './provider-usage';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTH_DAYS = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

/** A window's name without "limit", like `5-hour`. */
export const windowLabel = (label: string) => label.replace(/ (limit|window)$/i, '');

/** A reset label, like `11-07 5:00 AM`, as `Nov 7, 5:00 AM`, or nothing for one it can't read. */
export const usageResetDate = (value: string | null) => {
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

/** Rate limit resets banked for later, and when the next one expires. */
export const bankedLabel = ({ count, expiresLabel }: ProviderUsageBanked) => {
  const expires = usageResetDate(expiresLabel);

  return `↻ ${count} banked ${count === 1 ? 'reset' : 'resets'}${expires ? ` · expires ${expires}` : ''}`;
};
