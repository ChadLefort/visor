import type {
  ProviderUsageAccount,
  ProviderUsageBanked,
  ProviderUsageErrorReason,
  ProviderUsageFamily,
  ProviderUsageReading,
} from '@visor/shared/models/provider-usage';

export type ProviderFamily = Exclude<ProviderUsageFamily, 'claude-code'>;

export type UsageLimit = Omit<ProviderUsageAccount['limits'][number], 'percentageMeaning'>;

export type ProviderResult = {
  id: string;
  family: ProviderFamily;
  name: string;
  status: 'success' | 'error' | 'not-configured';
  limits: UsageLimit[];
  readings?: ProviderUsageReading[];
  errorMessage?: string;
  detail?: string;
  banked?: ProviderUsageBanked;
  /** Set when the provider rate limited the request; zero when it gave no hint. */
  retryAfterSeconds?: number;
  signInRequired?: boolean;
  errorReason?: ProviderUsageErrorReason;
  staleObservedAt?: string;
  accountName?: string;
};

export type KeychainCredentials = {
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
};
