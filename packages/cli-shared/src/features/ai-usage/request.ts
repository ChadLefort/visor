import type { ProviderUsageCredentialSource } from '@visor/shared/models/provider-usage';

export type UsageFetch = (
  input: Parameters<typeof fetch>[0],
  init?: Parameters<typeof fetch>[1],
) => Promise<Response>;

export type UsageRequestOptions = {
  fetch?: UsageFetch;
  onSource?: (source: ProviderUsageCredentialSource) => void;
};
