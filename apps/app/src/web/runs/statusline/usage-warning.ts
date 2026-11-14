import type { ProviderUsageSnapshot } from '@visor/shared/models/provider-usage';
import { hasFields, isBoolean, persistedStore } from '@visor/ui/state/persisted';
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

/** Whether the status line warns about this usage, as `AccountLimits` does for its meters. */
export const warnsOf = (usage?: ProviderUsageSnapshot) => {
  const account = usage?.account;

  if (account?.status !== 'success') return false;

  const percentages = account.limits.flatMap(({ percentage }) =>
    percentage === null ? [] : [percentage],
  );

  return nearLimit(percentages.length ? Math.max(...percentages.slice(0, 3)) : null);
};

export const rememberUsageWarning = (near: boolean) => {
  if (usageWarning.getState().near !== near) usageWarning.setState({ near });
};

export const useRememberedUsageWarning = () => useStore(usageWarning, (state) => state.near);
