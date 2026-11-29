import type {
  ProviderUsageBanked,
  ProviderUsageErrorReason,
  ProviderUsageFamily,
  ProviderUsageLimitAmount,
  ProviderUsageLimitKind,
  ProviderUsageReading,
} from '@visor/shared/models/provider-usage';

/** The family a TUI reading belongs to: Claude Code's login reads Anthropic's. */
export type ProviderFamily = Exclude<ProviderUsageFamily, 'claude-code'>;

export type UsageLimit = {
  label: string;
  kind: ProviderUsageLimitKind;
  /** The model a `model` limit counts alone. */
  model?: string;
  windowMinutes?: number;
  percentage: number | null;
  /** When it resets, as visor prints it, such as `03-14 9:30 PM`. */
  resetAt: string | null;
  /** The same moment in milliseconds, when the reader knows it. */
  resetTime?: number;
  /** The used and remaining amounts of a limit counted in money or units. */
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
  /** Codex's banked rate limit resets, when it has some. */
  banked?: ProviderUsageBanked;
  /** Set when the provider rate limited the request; zero when it gave no hint. */
  retryAfterSeconds?: number;
  /** Set when the login can't be refreshed and has to be signed in again. */
  signInRequired?: boolean;
  /** Why a read failed for now, so the last good one shows as out of date. */
  errorReason?: ProviderUsageErrorReason;
  /** Set when a re-check failed: when the limits kept from the last good read were read. */
  staleObservedAt?: string;
  /** Which account it is, like its email, when the provider says. */
  accountName?: string;
};

export type KeychainCredentials = {
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
};
