import type {
  PROVIDER_USAGE_PROTOCOL_VERSION,
  ProviderUsageAccount,
  ProviderUsageFamily,
} from '@visor/shared/models/provider-usage';

type Version = typeof PROVIDER_USAGE_PROTOCOL_VERSION;

export type UsageJsonResponse =
  | {
      protocolVersion: Version;
      ok: true;
      family: ProviderUsageFamily;
      account: ProviderUsageAccount | null;
    }
  | {
      protocolVersion: Version;
      ok: false;
      error: { code: 'INVALID_REQUEST' | 'USAGE_UNAVAILABLE'; message: string };
    };
