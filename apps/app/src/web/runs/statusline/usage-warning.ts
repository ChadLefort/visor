import type { ProviderUsageSnapshot } from '@visor/shared/models/provider-usage';

import { nearLimit } from './color';

type LimitMeter = { label: string; percentage: number };

// A window for one model family, like "Fable Weekly limit", shows only in the popover.
const MODEL_WINDOW = /^(fable|opus|sonnet|haiku)\b/i;

/**
 * The meters the status line shows: the account's time windows, such as 5-hour and weekly, and
 * paid extra usage when the account has it, the fullest of them, the one a ring shows and whether
 * it's near its limit.
 */
export const usageMeters = (usage?: ProviderUsageSnapshot) => {
  const account = usage?.account;

  const meters: LimitMeter[] =
    account?.status === 'success'
      ? account.limits
          .flatMap(({ label, percentage }) =>
            percentage === null || MODEL_WINDOW.test(label) ? [] : [{ label, percentage }],
          )
          .slice(0, 3)
      : [];

  const peak = meters.length ? Math.max(...meters.map(({ percentage }) => percentage)) : null;

  // A work Anthropic account is billed by its extra usage, so its spend against the monthly limit
  // is the one the ring shows, whatever the plan windows say.
  const extra =
    account?.status === 'success'
      ? account.limits.find(({ label, amount }) => label === 'Extra usage' && amount)
      : undefined;

  const primary =
    extra?.percentage != null
      ? { label: extra.label, percentage: extra.percentage }
      : meters.find(({ percentage }) => percentage === peak);

  return { meters, peak, primary, near: nearLimit(peak) };
};
