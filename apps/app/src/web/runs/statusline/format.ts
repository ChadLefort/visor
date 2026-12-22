import type { ProviderUsageRead } from '@visor/shared/models/provider-usage';

export const limitsLabel = (usage?: ProviderUsageRead) => {
  if (!usage) return 'Limits unavailable';

  if (usage.state === 'loading') return 'Limits loading';

  if (usage.state === 'error') return 'Limits error';

  if (usage.state !== 'ready' || !usage.account) return 'Limits unavailable';

  return `Limits${usage.stale ? ' · stale' : ''}`;
};
