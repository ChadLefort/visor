import type { ProviderUsageSnapshot } from '@visor/shared/models/provider-usage';
import { hasFields, isBoolean, persistedStore } from '@visor/ui/state/persisted';
import { useEffect } from 'react';
import { useStore } from 'zustand';

import { nearLimit } from './color';

type UsageWarning = { near: boolean };

/**
 * Whether the account was near a limit when its usage last showed on this device. A phone's resting
 * composer opens for that warning, so its skeleton opens from the first paint when it will be
 * open, rather than growing up the page once the usage lands.
 */
const usageWarning = persistedStore<UsageWarning>({
  key: 'visor:statusline:usage-warning',
  defaults: { near: false },
  accept: (value): value is UsageWarning => hasFields<UsageWarning>(value, { near: isBoolean }),
});

type LimitMeter = { label: string; percentage: number };

// A window for one model family, like "Fable Weekly limit", shows only in the popover.
const MODEL_WINDOW = /^(fable|opus|sonnet|haiku)\b/i;

/**
 * The meters the status line shows: the account's time windows, such as 5-hour and weekly, and
 * paid extra usage when the account has it, the fullest of them and whether it's near its limit.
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

  return { meters, peak, near: nearLimit(peak) };
};

/** Keeps whether `usage` warns for the next first paint, once there is usage to tell. */
export const useRememberUsageWarning = (
  usage: ProviderUsageSnapshot | undefined,
  near: boolean,
) => {
  const known = usage !== undefined;

  useEffect(() => {
    if (known && usageWarning.getState().near !== near) usageWarning.setState({ near });
  }, [known, near]);
};

export const useRememberedUsageWarning = () => useStore(usageWarning, (state) => state.near);
