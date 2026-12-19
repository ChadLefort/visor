import type { ProviderUsageSnapshot } from '@visor/shared/models/provider-usage';

export const signedIn = (usage: ProviderUsageSnapshot) => usage.reason !== 'account-not-configured';

export const firstRead = (usage: ProviderUsageSnapshot) =>
  usage.state === 'loading' && !usage.account;

export const shown = (usage: ProviderUsageSnapshot) => signedIn(usage) && !firstRead(usage);

export const successLimits = ({ account }: ProviderUsageSnapshot) =>
  account?.status === 'success' ? account.limits : [];
