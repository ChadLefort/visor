import type { ProviderUsageCredentialSource } from '@visor/shared/models/provider-usage';

import type { CopilotCredits } from './config';

export type UsageFetch = (
  input: Parameters<typeof fetch>[0],
  init?: Parameters<typeof fetch>[1],
) => Promise<Response>;

export type UsageRequestOptions = {
  /** Every request goes through it, token refreshes included, so fixtures answer them all. */
  fetch?: UsageFetch;
  copilotCredits?: CopilotCredits;
  onSource?: (source: ProviderUsageCredentialSource) => void;
};
