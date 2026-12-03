import type { Readable } from 'node:stream';

import type { AiUsageConfig } from '@visor/cli-shared/features/ai-usage/config';
import { readJsonRequest } from '@visor/cli-shared/features/ai-usage/json-request';
import {
  PROVIDER_USAGE_ANSWER_MAX_BYTES,
  PROVIDER_USAGE_ERRORS,
  PROVIDER_USAGE_PROTOCOL_VERSION,
  PROVIDER_USAGE_READ_MS,
  PROVIDER_USAGE_REQUEST_MAX_BYTES,
  PROVIDER_USAGE_REQUEST_MS,
  ProviderUsageRequestSchema,
} from '@visor/shared/models/provider-usage';
import type {
  ProviderUsageErrorCode,
  ProviderUsageResponse,
} from '@visor/shared/models/provider-usage';

import { createBoundedUsageFetch, queryUsageJson } from './json';
import { closeUsageHost } from './pi-usage/host';

const failure = (code: ProviderUsageErrorCode): ProviderUsageResponse => ({
  protocolVersion: PROVIDER_USAGE_PROTOCOL_VERSION,
  ok: false,
  error: {
    code,
    message:
      code === PROVIDER_USAGE_ERRORS.unreadable
        ? 'Invalid usage JSON request.'
        : 'Usage is unavailable.',
  },
});

export const readUsageRequest = async (input: Readable, signal: AbortSignal) =>
  ProviderUsageRequestSchema.parse(
    await readJsonRequest(input, signal, PROVIDER_USAGE_REQUEST_MAX_BYTES),
  );

export const runUsageJson = async (readToggles: () => AiUsageConfig) => {
  let response: ProviderUsageResponse;
  let invalid = true;
  const controller = new AbortController();
  const cancel = () => controller.abort();

  process.once('SIGTERM', cancel);
  process.once('SIGINT', cancel);

  try {
    if (process.argv.length !== 3 || process.argv[2] !== '--ai-usage-json') {
      throw new Error('Invalid arguments');
    }

    const request = await readUsageRequest(
      process.stdin,
      AbortSignal.any([controller.signal, AbortSignal.timeout(PROVIDER_USAGE_REQUEST_MS)]),
    );

    invalid = false;

    const toggles = readToggles();

    const signal = AbortSignal.any([
      controller.signal,
      AbortSignal.timeout(PROVIDER_USAGE_READ_MS),
    ]);

    response = await queryUsageJson(request, {
      signal,
      fetch: createBoundedUsageFetch(signal),
      toggles,
    });

    if (Buffer.byteLength(JSON.stringify(response)) > PROVIDER_USAGE_ANSWER_MAX_BYTES) {
      throw new Error('Response limit exceeded');
    }
  } catch {
    response = failure(
      invalid ? PROVIDER_USAGE_ERRORS.unreadable : PROVIDER_USAGE_ERRORS.unavailable,
    );
  } finally {
    await closeUsageHost();
    process.removeListener('SIGTERM', cancel);
    process.removeListener('SIGINT', cancel);
  }

  process.stdout.write(`${JSON.stringify(response)}\n`);

  return response.ok ? 0 : 1;
};
