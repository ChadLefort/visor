import {
  type ManagedCommand,
  ManagedReplySchema,
  type ManagedRequest,
  ManagedRequests,
  type ManagedResult,
  ManagedResults,
} from '@visor/shared/managed-protocol';
import { RequestError } from '@visor/shared/responses';
import * as z from 'zod/mini';

import { cliExecutable } from '@/server/cli/executable';
import { capture } from '@/server/processes/capture';
import { BACKEND_ONLY_ENVIRONMENT } from '@/server/processes/environment';

export type ManagedCli = {
  services: (sourceRepo: string, signal?: AbortSignal) => Promise<ManagedResult<'services'>>;
  prepare: (
    input: ManagedRequest<'prepare'>,
    signal?: AbortSignal,
  ) => Promise<ManagedResult<'prepare'>>;
  start: (input: ManagedRequest<'start'>, signal?: AbortSignal) => Promise<ManagedResult<'start'>>;
  phone: (
    workspace: string,
    service: string,
    signal?: AbortSignal,
  ) => Promise<ManagedResult<'phone'>>;
  status: (workspace: string, signal?: AbortSignal) => Promise<ManagedResult<'status'>>;
  stop: (workspace: string, signal?: AbortSignal) => Promise<ManagedResult<'stop'>>;
  remove: (workspace: string, signal?: AbortSignal) => Promise<ManagedResult<'remove'>>;
};

/**
 * How a managed command failed: visor couldn't be run or gave no answer, ran out of time, or
 * answered with a refusal of its own.
 */
type ManagedFailure = 'unavailable' | 'timeout' | 'refused';

/** A worktree or dev server problem the owner or agent can act on. */
export class ManagedError extends RequestError {
  constructor(
    message: string,
    readonly failure?: ManagedFailure,
  ) {
    super('managed-conflict', message);
    this.name = 'ManagedError';
  }
}

// Installs and three-minute startups fit; a hung CLI doesn't hold a stage forever.
const TIMEOUT_MS = 15 * 60_000;
// Stopping waits ten seconds for each service's processes, and a container's for Docker.
const STOP_TIMEOUT_MS = 2 * 60_000;

// What Node's spawn said when stopped; Bun's says it only when stopped before the command starts.
const ABORTED = 'The operation was aborted';

type Run = { executable: string; timeout: number; signal?: AbortSignal };

const run = async ({ executable, timeout, signal }: Run, command: string, input: object) => {
  const timer = AbortSignal.timeout(timeout);
  const stop = AbortSignal.any([timer, ...(signal ? [signal] : [])]);
  const name = `${executable} managed ${command}`;

  const { stdout, stderr } = await capture([executable, 'managed', command], {
    env: { ...process.env, ...BACKEND_ONLY_ENVIRONMENT },
    input: JSON.stringify(input),
    signal: stop,
  }).catch((error: unknown) => {
    throw new ManagedError(
      `${name} failed: ${error instanceof Error ? error.message : error}. In a checkout, run bun run cli:build.`,
      'unavailable',
    );
  });

  if (stop.aborted)
    throw new ManagedError(`${name} failed: ${ABORTED}`, timer.aborted ? 'timeout' : 'unavailable');

  const line = stdout.trim().split('\n').at(-1) ?? '';
  let reply: z.infer<typeof ManagedReplySchema>;

  try {
    reply = ManagedReplySchema.parse(JSON.parse(line));
  } catch {
    throw new ManagedError(
      `${name} gave no answer.${stderr ? ` ${stderr.trim().slice(-500)}` : ''}`,
      'unavailable',
    );
  }

  if (reply.ok) return reply.result;

  throw new ManagedError(reply.error ?? `${name} failed.`, 'refused');
};

// Each command's schemas, typed so one command's request and answer go together.
const requests: { [C in ManagedCommand]: z.core.$ZodType<ManagedRequest<C>> } = ManagedRequests;
const results: { [C in ManagedCommand]: z.core.$ZodType<ManagedResult<C>> } = ManagedResults;

// Checks the request before it goes and the answer when it comes back.
const call = async <C extends ManagedCommand>(
  executable: string,
  command: C,
  input: ManagedRequest<C>,
  signal?: AbortSignal,
  timeout = TIMEOUT_MS,
): Promise<ManagedResult<C>> => {
  const sent = await run(
    { executable, timeout, signal },
    command,
    z.parse(requests[command], input),
  );

  const answer = z.safeParse(results[command], sent);

  if (!answer.success)
    throw new ManagedError('The managed CLI returned an invalid answer.', 'unavailable');

  return answer.data;
};

export const createManagedCli = (
  executable: string,
  { stopTimeout = STOP_TIMEOUT_MS }: { stopTimeout?: number } = {},
): ManagedCli => ({
  services: (sourceRepo, signal) => call(executable, 'services', { sourceRepo }, signal),
  prepare: (input, signal) => call(executable, 'prepare', input, signal),
  start: (input, signal) => call(executable, 'start', input, signal),
  phone: (workspace, service, signal) => call(executable, 'phone', { workspace, service }, signal),
  status: (workspace, signal) => call(executable, 'status', { workspace }, signal, stopTimeout),
  stop: (workspace, signal) => call(executable, 'stop', { workspace }, signal, stopTimeout),
  remove: (workspace, signal) => call(executable, 'remove', { workspace }, signal, stopTimeout),
});

// visor picks the provider from the repository each request names, so one CLI serves them all.
export const managedCli = () => createManagedCli(cliExecutable());

/** The provider visor picks for a repository, which visor decides rather than Visor. */
export const managedProvider = (
  sourceRepo: string,
  executable = cliExecutable(),
  signal?: AbortSignal,
) => call(executable, 'provider', { sourceRepo }, signal);
