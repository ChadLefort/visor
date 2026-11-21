import type { Readable } from 'node:stream';

import type { AiUsageConfig } from '@visor/cli-shared/types/common';
import { readJsonRequest } from '@visor/cli-shared/utils/json-request';
import {
  PROVIDER_USAGE_PROTOCOL_VERSION,
  ProviderUsageRequestSchema,
} from '@visor/shared/models/provider-usage';

import { createBoundedUsageFetch, queryUsageJson } from './json';
import type { UsageJsonResponse } from './json-protocol';
import { closeUsageHost } from './pi-usage/host';

const failure = (code: 'INVALID_REQUEST' | 'USAGE_UNAVAILABLE'): UsageJsonResponse => ({
  protocolVersion: PROVIDER_USAGE_PROTOCOL_VERSION,
  ok: false,
  error: {
    code,
    message: code === 'INVALID_REQUEST' ? 'Invalid usage JSON request.' : 'Usage is unavailable.',
  },
});

export const readUsageRequest = async (input: Readable, signal: AbortSignal) =>
  ProviderUsageRequestSchema.parse(await readJsonRequest(input, signal, 4096));

/** Answers one usage request on stdout, leaving out what the CLI's config.json switches off. */
export const runUsageJson = async (readToggles: () => AiUsageConfig) => {
  let response: UsageJsonResponse;
  let invalid = true;
  const controller = new AbortController();
  const cancel = () => controller.abort();

  process.once('SIGTERM', cancel);
  process.once('SIGINT', cancel);

  try {
    if (process.argv.length !== 3 || process.argv[2] !== '--ai-usage-json')
      throw new Error('Invalid arguments');

    const request = await readUsageRequest(
      process.stdin,
      AbortSignal.any([controller.signal, AbortSignal.timeout(2000)]),
    );

    invalid = false;

    const toggles = readToggles();
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]);

    response = await queryUsageJson(request, {
      signal,
      fetch: createBoundedUsageFetch(signal),
      toggles,
    });

    if (Buffer.byteLength(JSON.stringify(response)) > 65536)
      throw new Error('Response limit exceeded');
  } catch {
    response = failure(invalid ? 'INVALID_REQUEST' : 'USAGE_UNAVAILABLE');
  } finally {
    await closeUsageHost();
    process.removeListener('SIGTERM', cancel);
    process.removeListener('SIGINT', cancel);
  }

  process.stdout.write(`${JSON.stringify(response)}\n`);

  return response.ok ? 0 : 1;
};
