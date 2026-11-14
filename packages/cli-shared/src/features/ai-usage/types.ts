import type { ProviderUsageFamily } from '@visor/shared/models/provider-usage';

/** The family a TUI reading belongs to: Claude Code's login reads Anthropic's. */
export type ProviderFamily = Exclude<ProviderUsageFamily, 'claude-code'>;

export type UsageLimit = {
  label: string;
  percentage: number | null;
  resetAt: string | null;
};

export type ProviderResult = {
  id: string;
  family: ProviderFamily;
  name: string;
  status: 'success' | 'error' | 'not-configured';
  limits: UsageLimit[];
  errorMessage?: string;
  detail?: string;
  /** Set when the provider rate limited the request; zero when it gave no hint. */
  retryAfterSeconds?: number;
  /** Set when the login can't be refreshed and has to be signed in again. */
  signInRequired?: boolean;
};

export type KeychainCredentials = {
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
};
