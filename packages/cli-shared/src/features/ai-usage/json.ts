import type { AiUsageConfig } from '@visor/cli-shared/features/ai-usage/config';
import { readBounded } from '@visor/shared/bounded-body';
import {
  isOwnUsageFamily,
  PROVIDER_USAGE_LABELS,
  PROVIDER_USAGE_MAX_LIMITS,
  PROVIDER_USAGE_MAX_READINGS,
  PROVIDER_USAGE_PROTOCOL_VERSION,
} from '@visor/shared/models/provider-usage';
import type {
  CliUsageFamily,
  ProviderUsageAccount,
  ProviderUsageCredentialSource,
  ProviderUsageRequest,
  ProviderUsageResponse,
} from '@visor/shared/models/provider-usage';

import { switchedOff, USAGE_READERS } from './providers';
import type { UsageFetch, UsageRequestOptions } from './request';
import type { ProviderResult, UsageLimit } from './types';

const toLimit = ({ percentage, ...limit }: UsageLimit) => ({
  ...limit,
  percentage:
    typeof percentage === 'number' && Number.isFinite(percentage) && percentage >= 0
      ? percentage
      : null,
  percentageMeaning: 'used' as const,
});

const toAccount = (
  family: CliUsageFamily,
  source: ProviderUsageCredentialSource,
  result: ProviderResult,
): ProviderUsageAccount => {
  if (result.limits.length > PROVIDER_USAGE_MAX_LIMITS) throw new Error('Limit count exceeded');

  const readings = result.status === 'success' ? (result.readings ?? []) : [];

  if (readings.length > PROVIDER_USAGE_MAX_READINGS) throw new Error('Reading count exceeded');

  return {
    label: PROVIDER_USAGE_LABELS[family],
    credentialSource: source,
    status: result.status,
    ...(result.status === 'error'
      ? { errorCode: result.signInRequired ? 'SIGN_IN_REQUIRED' : 'USAGE_UNAVAILABLE' }
      : {}),
    ...(result.status === 'error' && !result.signInRequired && result.errorReason
      ? { errorReason: result.errorReason }
      : {}),
    ...(result.accountName ? { accountName: result.accountName } : {}),
    observedAt: new Date().toISOString(),
    cacheAgeMs: 0,
    stale: false,
    ...(result.status === 'success' && result.banked ? { banked: result.banked } : {}),
    limits: result.status === 'success' ? result.limits.map(toLimit) : [],
    ...(readings.length ? { readings } : {}),
  };
};

export const queryUsageJson = async (
  request: ProviderUsageRequest,
  options: UsageRequestOptions & { signal: AbortSignal; toggles?: AiUsageConfig },
): Promise<ProviderUsageResponse> => {
  options.signal.throwIfAborted();

  const { toggles, ...rest } = options;
  const { family } = request;

  if (switchedOff(family, toggles)) {
    return { protocolVersion: PROVIDER_USAGE_PROTOCOL_VERSION, ok: true, family, account: null };
  }

  let source: ProviderUsageCredentialSource = isOwnUsageFamily(family) ? 'unknown' : 'pi';

  const result = await USAGE_READERS[family].read({
    ...rest,
    onSource: (value) => {
      source = value;
    },
  });

  return {
    protocolVersion: PROVIDER_USAGE_PROTOCOL_VERSION,
    ok: true,
    family,
    account: result && toAccount(family, source, result),
  };
};

export const createBoundedUsageFetch = (signal: AbortSignal): UsageFetch => {
  const bounded: UsageFetch = async (input, init) => {
    signal.throwIfAborted();

    const response = await fetch(input, {
      ...init,
      redirect: 'error',
      signal: AbortSignal.any([signal, ...(init?.signal ? [init.signal] : [])]),
    });

    if (!response.body) return response;

    const bytes = await readBounded(response.body, { limit: 1_048_576, signal });

    return new Response(bytes, {
      status: response.status,
      statusText: response.statusText,
      headers: response.headers,
    });
  };

  return bounded;
};
