import type {
  ProviderUsageBanked,
  ProviderUsageErrorReason,
  ProviderUsageFamily,
  ProviderUsageLimitAmount,
  ProviderUsageLimitKind,
  ProviderUsageReading,
} from '@visor/shared/models/provider-usage';

export type ProviderFamily = Exclude<ProviderUsageFamily, 'claude-code'>;

export type UsageLimit = {
  label: string;
  kind: ProviderUsageLimitKind;
  model?: string;
  windowMinutes?: number;
  percentage: number | null;
  resetAt: string | null;
  resetTime?: number;
  amount?: ProviderUsageLimitAmount;
};

export type ProviderResult = {
  id: string;
  family: ProviderFamily;
  name: string;
  status: 'success' | 'error' | 'not-configured';
  limits: UsageLimit[];
  /** Balances, spend and the like, which are never a share of a limit. */
  readings?: ProviderUsageReading[];
  errorMessage?: string;
  detail?: string;
  banked?: ProviderUsageBanked;
  /** Set when the provider rate limited the request; zero when it gave no hint. */
  retryAfterSeconds?: number;
  signInRequired?: boolean;
  errorReason?: ProviderUsageErrorReason;
  /** Set when a re-check failed: when the limits kept from the last good read were read. */
  staleObservedAt?: string;
  accountName?: string;
};

export type KeychainCredentials = {
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
};
