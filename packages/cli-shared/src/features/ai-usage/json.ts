import type { AiUsageConfig } from '@visor/cli-shared/types/common';
import {
  isProviderUsageLimitLabel,
  PROVIDER_USAGE_LABELS,
  PROVIDER_USAGE_MAX_LIMITS,
  PROVIDER_USAGE_RESET_LABEL,
  type ProviderUsageAccount,
  type ProviderUsageCredentialSource,
  type ProviderUsageFamily,
  type ProviderUsageRequest,
} from '@visor/shared/models/provider-usage';

import type { UsageJsonResponse } from './json-protocol';
import { USAGE_READERS } from './providers';
import type { UsageFetch, UsageRequestOptions } from './request';
import type { ProviderResult } from './types';

const safeLabel = (label: string, fallback: string) => {
  if (isProviderUsageLimitLabel(label)) return label;

  if (label.endsWith(' included AI credits')) return 'Organization included AI credits';

  return fallback;
};

const BANKED = /^Banked: (\d{1,4})(?: \(expires (\d{2}-\d{2} \d{1,2}:\d{2} [AP]M)\))?$/;

export const bankedResets = (detail?: string) => {
  const match = BANKED.exec(detail ?? '');

  return match ? { banked: { count: Number(match[1]), expiresLabel: match[2] ?? null } } : {};
};

const toAccount = (
  family: ProviderUsageFamily,
  source: ProviderUsageCredentialSource,
  result: ProviderResult,
): ProviderUsageAccount => {
  if (result.limits.length > PROVIDER_USAGE_MAX_LIMITS) throw new Error('Limit count exceeded');

  return {
    label: PROVIDER_USAGE_LABELS[family],
    credentialSource: source,
    status: result.status,
    ...(result.status === 'error'
      ? { errorCode: result.signInRequired ? 'SIGN_IN_REQUIRED' : 'USAGE_UNAVAILABLE' }
      : {}),
    observedAt: new Date().toISOString(),
    cacheAgeMs: 0,
    stale: false,
    ...(result.status === 'success' ? bankedResets(result.detail) : {}),
    limits:
      result.status === 'success'
        ? result.limits.map((limit, index) => ({
            label: safeLabel(limit.label, `Limit ${index + 1}`),
            percentage:
              typeof limit.percentage === 'number' &&
              Number.isFinite(limit.percentage) &&
              limit.percentage >= 0
                ? limit.percentage
                : null,
            percentageMeaning: 'used',
            resetLabel:
              limit.resetAt && PROVIDER_USAGE_RESET_LABEL.test(limit.resetAt)
                ? limit.resetAt
                : null,
            resetAt: null,
          }))
        : [],
  };
};

export const queryUsageJson = async (
  request: ProviderUsageRequest,
  options: UsageRequestOptions & { signal: AbortSignal; toggles?: AiUsageConfig },
): Promise<UsageJsonResponse> => {
  options.signal.throwIfAborted();

  const { toggles, ...rest } = options;
  const { family } = request;
  const { toggle, read } = USAGE_READERS[family];

  // A family switched off in config.json reports no account, as if none were set up.
  if (!(toggles?.[toggle] ?? true)) return { protocolVersion: 2, ok: true, family, account: null };

  let source: ProviderUsageCredentialSource = 'unknown';

  const result = await read({
    ...rest,
    copilotCredits: toggles?.copilot_credits,
    onSource: (value) => {
      source = value;
    },
  });

  return {
    protocolVersion: 2,
    ok: true,
    family,
    account: result && toAccount(family, source, result),
  };
};

export const createBoundedUsageFetch = (
  signal: AbortSignal,
  transport: UsageFetch = fetch,
): UsageFetch => {
  const bounded: UsageFetch = async (input, init) => {
    signal.throwIfAborted();

    const response = await transport(input, {
      ...init,
      redirect: 'error',
      signal: AbortSignal.any([signal, ...(init?.signal ? [init.signal] : [])]),
    });

    const reader = response.body?.getReader();

    if (!reader) return response;

    const chunks: Uint8Array[] = [];
    let size = 0;

    const cancel = () => {
      void reader.cancel().catch(() => {
        // Cancellation can race the response stream closing.
      });
    };

    signal.addEventListener('abort', cancel, { once: true });

    try {
      for (;;) {
        signal.throwIfAborted();

        const chunk = await reader.read();

        signal.throwIfAborted();

        if (chunk.done) break;

        size += chunk.value.byteLength;

        if (size > 1_048_576) throw new Error('Response limit exceeded');

        chunks.push(chunk.value);
      }
    } finally {
      signal.removeEventListener('abort', cancel);
      await reader.cancel().catch(() => {
        // The bounded reader may already have cancelled or exhausted this stream.
      });
    }

    return new Response(Buffer.concat(chunks), {
      status: response.status,
      statusText: response.statusText,
      headers: response.headers,
    });
  };

  return bounded;
};
