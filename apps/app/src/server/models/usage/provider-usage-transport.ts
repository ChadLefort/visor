import {
  PROVIDER_USAGE_ANSWER_MAX_BYTES,
  PROVIDER_USAGE_ANSWER_MS,
} from '@visor/shared/models/provider-usage';
import type {
  ProviderUsageAccount,
  ProviderUsageRequest,
} from '@visor/shared/models/provider-usage';

import { capture } from '~/lib/processes/capture';

import {
  isOutdatedAnswer,
  OutdatedCliError,
  parseProviderUsageResponse,
} from './provider-usage-protocol';

export type ProviderUsageTransport = (
  request: ProviderUsageRequest,
  signal: AbortSignal,
) => Promise<ProviderUsageAccount | null>;

const unavailable = () => new Error('Usage is unavailable.');

const runUsageCommand = async (
  executable: string,
  request: ProviderUsageRequest,
  signal: AbortSignal,
) => {
  // oxlint-disable-next-line visor/comments -- spawn errors include the executable path
  // Spawning throws for a missing or unrunnable executable, and that error names its path.
  const result = await capture([executable, '--ai-usage-json'], {
    input: `${JSON.stringify(request)}\n`,
    signal,
    maxBuffer: PROVIDER_USAGE_ANSWER_MAX_BYTES,
    stderr: 'ignore',
  }).catch(() => {
    throw unavailable();
  });

  if (signal.aborted || result.overLimit) throw unavailable();

  if (isOutdatedAnswer(result.stdout)) throw new OutdatedCliError(executable);

  if (!result.ok) throw unavailable();

  try {
    return parseProviderUsageResponse(result.stdout, request);
  } catch {
    throw unavailable();
  }
};

const findExecutable = (executable: string | (() => string)) => {
  if (typeof executable === 'string') return executable;

  try {
    return executable();
  } catch {
    // Settings says why; the error can name the owner's paths.
    throw unavailable();
  }
};

export const createProviderUsageTransport = (
  executable: string | (() => string),
  timeoutMs = PROVIDER_USAGE_ANSWER_MS,
): ProviderUsageTransport => {
  return async (request, cancellation) => {
    const signal = AbortSignal.any([cancellation, AbortSignal.timeout(timeoutMs)]);

    signal.throwIfAborted();

    return runUsageCommand(findExecutable(executable), request, signal);
  };
};
