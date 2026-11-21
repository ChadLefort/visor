import { spawn } from 'node:child_process';
import { statSync } from 'node:fs';

import {
  PROVIDER_USAGE_ANSWER_MAX_BYTES,
  PROVIDER_USAGE_ANSWER_MS,
  type ProviderUsageAccount,
  type ProviderUsageRequest,
} from '@visor/shared/models/provider-usage';

import { killWithGrace } from '@/lib/process-termination.server';

import {
  isOutdatedAnswer,
  OutdatedCliError,
  parseProviderUsageResponse,
} from './provider-usage-protocol';

export type ProviderUsageTransport = (
  request: ProviderUsageRequest,
  signal: AbortSignal,
) => Promise<ProviderUsageAccount | null>;

const spawnUsage = (executable: string) =>
  spawn(executable, ['--ai-usage-json'], {
    stdio: ['pipe', 'pipe', 'pipe'],
    windowsHide: true,
  });

type UsageRun = {
  child: ReturnType<typeof spawnUsage>;
  signal: AbortSignal;
  graceMs: number;
  chunks: Buffer[];
  bytes: number;
  stderrBytes: number;
  failed: boolean;
  finished: boolean;
  terminate?: ReturnType<typeof setTimeout>;
  abandon?: ReturnType<typeof setTimeout>;
  resolve: (account: ProviderUsageAccount | null) => void;
  reject: (error: Error) => void;
  cancel: () => void;
};

const unavailable = () => new Error('Usage is unavailable.');

const finishRun = (run: UsageRun, account?: ProviderUsageAccount | null, error?: Error) => {
  if (run.finished) return;

  run.finished = true;
  run.signal.removeEventListener('abort', run.cancel);
  clearTimeout(run.terminate);
  clearTimeout(run.abandon);

  if (account === undefined) run.reject(error ?? unavailable());
  else run.resolve(account);
};

const cancelRun = (run: UsageRun) => {
  const { child } = run;

  if (run.failed || run.finished) return;

  run.failed = true;
  child.stdin.destroy();

  // Only signal the process handle created here, never an adopted PID or process group.
  run.terminate = killWithGrace(
    (signal) => {
      if (child.exitCode === null && child.signalCode === null) child.kill(signal);
    },
    run.graceMs,
    () => {
      run.abandon = setTimeout(() => {
        child.stdout.destroy();
        child.stderr.destroy();
        child.unref();
        finishRun(run);
      }, run.graceMs);
    },
  );
};

const watchOutput = (run: UsageRun) => {
  const { child } = run;

  child.stdin.on('error', run.cancel);
  child.stdout.on('error', run.cancel);
  child.stderr.on('error', run.cancel);
  child.stdout.on('data', (chunk: Buffer) => {
    if (run.failed) return;

    run.bytes += chunk.length;

    if (run.bytes > PROVIDER_USAGE_ANSWER_MAX_BYTES) return run.cancel();

    run.chunks.push(chunk);
  });
  child.stderr.on('data', (chunk: Buffer) => {
    run.stderrBytes += chunk.length;

    if (run.stderrBytes > 8192) run.cancel();
  });
};

const runUsageCommand = (
  executable: string,
  request: ProviderUsageRequest,
  signal: AbortSignal,
  graceMs: number,
) =>
  new Promise<ProviderUsageAccount | null>((resolve, reject) => {
    const child = spawnUsage(executable);

    const run: UsageRun = {
      child,
      signal,
      graceMs,
      chunks: [],
      bytes: 0,
      stderrBytes: 0,
      failed: false,
      finished: false,
      resolve,
      reject,
      cancel: () => cancelRun(run),
    };

    signal.addEventListener('abort', run.cancel, { once: true });
    child.on('error', () => {
      run.failed = true;
      finishRun(run);
    });
    watchOutput(run);
    child.on('close', (code) => {
      if (run.failed || signal.aborted) return finishRun(run);

      const text = Buffer.concat(run.chunks).toString('utf8');

      // An older visor turns this version's request down, or answers in its own version.
      if (isOutdatedAnswer(text))
        return finishRun(run, undefined, new OutdatedCliError(executable));

      if (code !== 0) return finishRun(run);

      try {
        finishRun(run, parseProviderUsageResponse(text, request));
      } catch {
        // Malformed usage output completes this run as unavailable.

        finishRun(run);
      }
    });
    child.stdin.end(`${JSON.stringify(request)}\n`);

    if (signal.aborted) run.cancel();
  });

// Found on each read, so a visor that was missing or unusable at startup answers once it's fixed.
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
  terminateGraceMs?: number;
  /** The app's own visor, for usage when the one named is too old to read it. */
  fallback?: () => string | undefined;
  /** Told once for each visor found too old, and the one used instead. */
  outdated?: (executable: string, fallback: string | undefined) => void;
};

export const createProviderUsageTransport = (
  executable: string | (() => string),
  options: TransportOptions = {},
): ProviderUsageTransport => {
  // The visors found too old, by their build, which go straight to the fallback until rebuilt.
  const outdated = new Set<string>();
  const build = (path: string) => `${path}\0${statSync(path, { throwIfNoEntry: false })?.mtimeMs}`;

  const run = (path: string, request: ProviderUsageRequest, signal: AbortSignal) =>
    runUsageCommand(path, request, signal, options.terminateGraceMs ?? 500);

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
      if (usable) return run(usable, request, signal);

      throw new OutdatedCliError(named);
    }

    try {
      return await run(named, request, signal);
    } catch (error) {
      if (!(error instanceof OutdatedCliError)) throw error;

      outdated.add(build(named));
      options.outdated?.(named, usable);

      if (!usable) throw error;

      return run(usable, request, signal);
    }
  };
};
