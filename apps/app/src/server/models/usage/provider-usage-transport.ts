import { statSync } from 'node:fs';

import {
  PROVIDER_USAGE_ANSWER_MAX_BYTES,
  PROVIDER_USAGE_ANSWER_MS,
} from '@visor/shared/models/provider-usage';
import type {
  ProviderUsageAccount,
  ProviderUsageRequest,
} from '@visor/shared/models/provider-usage';

import { capture } from '~/server/processes/capture';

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

  // An older visor turns this version's request down, or answers in its own version.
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

type TransportOptions = {
  timeoutMs?: number;
  fallback?: () => string | undefined;
  outdated?: (executable: string, fallback: string | undefined) => void;
};

export const createProviderUsageTransport = (
  executable: string | (() => string),
  options: TransportOptions = {},
): ProviderUsageTransport => {
  const outdated = new Set<string>();
  const build = (path: string) => `${path}\0${statSync(path, { throwIfNoEntry: false })?.mtimeMs}`;

  return async (request, cancellation) => {
    const signal = AbortSignal.any([
      cancellation,
      AbortSignal.timeout(options.timeoutMs ?? PROVIDER_USAGE_ANSWER_MS),
    ]);

    signal.throwIfAborted();

    const named = findExecutable(executable);
    const fallback = options.fallback?.();
    const usable = fallback && fallback !== named ? fallback : undefined;

    if (outdated.has(build(named))) {
      if (usable) return runUsageCommand(usable, request, signal);

      throw new OutdatedCliError(named);
    }

    try {
      return await runUsageCommand(named, request, signal);
    } catch (error) {
      if (!(error instanceof OutdatedCliError)) throw error;

      outdated.add(build(named));
      options.outdated?.(named, usable);

      if (!usable) throw error;

      return runUsageCommand(usable, request, signal);
    }
  };
};
