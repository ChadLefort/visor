import type { ProviderUsageCredentialSource } from '@visor/shared/models/provider-usage';

import type { UsageHost } from './pi-usage/host';

export type UsageFetch = (
  input: Parameters<typeof fetch>[0],
  init?: Parameters<typeof fetch>[1],
) => Promise<Response>;

export type UsageRequestOptions = {
  /** Every request visor makes itself goes through it, so fixtures answer them all. */
  fetch?: UsageFetch;
  onSource?: (source: ProviderUsageCredentialSource) => void;
  /**
   * The GitHub CLI login's token, for an organization's Copilot pool, or null without a login. It
   * throws when gh can't answer. Fixtures stand in for gh.
   */
  githubToken?: (signal: AbortSignal) => Promise<string | null>;
  /** Pi's usage session, started on first use; fixtures stand in for Pi and pi-usage. */
  host?: () => Promise<UsageHost>;
};
