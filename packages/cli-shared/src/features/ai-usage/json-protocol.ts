import type {
  ProviderUsageAccount,
  ProviderUsageFamily,
} from '@visor/shared/models/provider-usage';

export type UsageJsonResponse =
  | {
      protocolVersion: 2;
      ok: true;
      family: ProviderUsageFamily;
      account: ProviderUsageAccount | null;
    }
  | {
      protocolVersion: 2;
      ok: false;
      error: { code: 'INVALID_REQUEST' | 'USAGE_UNAVAILABLE'; message: string };
    };
