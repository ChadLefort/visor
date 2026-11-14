import { bankedResets } from '@visor/cli-shared/features/ai-usage/json';
import type { ProviderResult, UsageLimit } from '@visor/cli-shared/features/ai-usage/types';

const isCodexSparkLimit = (result: ProviderResult, limit: UsageLimit) =>
  result.family === 'codex' && /codex[-_\s]?spark/i.test(limit.label);

const isHiddenUsageLimit = (result: ProviderResult, limit: UsageLimit) =>
  isCodexSparkLimit(result, limit);

export const getVisibleUsageLimits = (result: ProviderResult, showMore: boolean): UsageLimit[] => {
  if (result.status !== 'success' || showMore) return result.limits;

  return result.limits.filter((limit) => !isHiddenUsageLimit(result, limit));
};

export const hasHiddenUsageLimits = (results: ProviderResult[]): boolean =>
  results.some((result) => result.limits.some((limit) => isHiddenUsageLimit(result, limit)));

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** A window's name without "limit", and Copilot's allowance, named after the organization, cut to what it is. */
export const windowLabel = (label: string) =>
  label.endsWith(' included AI credits') ? 'AI credits' : label.replace(/ (limit|window)$/i, '');

// A loader's "11-07 5:00 AM" as "Nov 7, 5:00 AM", as the app shows it.
const usageDate = (value: string | null) => {
  const match = /^(\d{2})-(\d{2}) (\d{1,2}:\d{2} [AP]M)$/.exec(value ?? '');
  const month = match ? MONTHS[Number(match[1]) - 1] : undefined;

  return match && month ? `${month} ${Number(match[2])}, ${match[3]}` : undefined;
};

/** When a window resets; extra usage reports none, but it renews on the 1st. Empty when unknown. */
export const resetLabel = (limit: UsageLimit, now = new Date()) => {
  const date = usageDate(limit.resetAt);

  if (date) return `↻ ${date}`;

  return limit.label === 'Extra usage' ? `↻ ${MONTHS[(now.getMonth() + 1) % 12]} 1` : '';
};

// Copilot's credits as "1,990 / 12,000".
const CREDITS = /^([\d,]+) \/ ([\d,]+)$/;

type UsageNote = {
  stale: boolean;
  text: string;
  /** A count that can sit beside its window instead of below. */
  inline?: boolean;
};

/** What a provider adds to its windows: banked resets, why its reading is old, or credits used. */
export const usageNote = (result: ProviderResult): UsageNote | undefined => {
  const detail = result.status === 'success' ? result.detail : undefined;
  const { banked } = bankedResets(detail);

  if (banked) {
    const { count } = banked;
    const expires = usageDate(banked.expiresLabel);

    return {
      stale: false,
      text: `↻ ${count} banked ${count === 1 ? 'reset' : 'resets'}${expires ? ` · expires ${expires}` : ''}`,
    };
  }

  // A cached reading, kept while the provider is rate limited or unreachable.
  if (detail?.startsWith('Cached '))
    return { stale: true, text: `Usage may be out of date · ${detail}` };

  const credits = CREDITS.exec(detail ?? '');

  if (credits) return { stale: false, inline: true, text: `${credits[1]} of ${credits[2]} used` };

  return detail &&
    result.limits.length > 0 &&
    !result.limits.some((limit) => limit.label === detail)
    ? { stale: false, text: detail }
    : undefined;
};

/** A provider's highest reading among the windows shown, which runs out first; -1 without one. */
export const usagePeak = (result: ProviderResult) =>
  Math.max(
    -1,
    ...(result.status === 'success' ? getVisibleUsageLimits(result, false) : []).map(
      (limit) => limit.percentage ?? -1,
    ),
  );

/** Most used first, as the app's Usage page lists them. */
export const mostUsedFirst = (a: UsageLimit, b: UsageLimit) =>
  (b.percentage ?? -1) - (a.percentage ?? -1);
