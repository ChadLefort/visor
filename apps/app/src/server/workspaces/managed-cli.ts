import { ManagedRequests, ManagedResults } from '@visor/shared/cli/managed-protocol';
import type {
  ManagedCommand,
  ManagedRequest,
  ManagedResult,
} from '@visor/shared/cli/managed-protocol';
import type { PortRange } from '@visor/shared/network';
import { RequestError } from '@visor/shared/responses';
import { VmSetupLineSchema } from '@visor/shared/vms/vm-protocol';
import type { VmSetupStep } from '@visor/shared/vms/vm-protocol';
import * as z from 'zod/mini';

import { cliExecutable } from '~/server/cli/executable';
import { readReply } from '~/server/cli/reply';
import { capture } from '~/server/processes/capture';
import { BACKEND_ONLY_ENVIRONMENT } from '~/server/processes/environment';
import { VM_BUILD_TIMEOUT_MS } from '~/server/vms/vm-cli';

export type ManagedCli = {
  services: (sourceRepo: string, signal?: AbortSignal) => Promise<ManagedResult<'services'>>;
  prepare: (
    input: ManagedRequest<'prepare'>,
    signal?: AbortSignal,
    onStep?: (step: VmSetupStep) => void,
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

type ManagedFailure = 'unavailable' | 'timeout' | 'refused';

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

type Run = {
  executable: string;
  timeout: number;
  signal?: AbortSignal;
  onStep?: (step: VmSetupStep) => void;
};

const stepIn = (line: string) => {
  try {
    return VmSetupLineSchema.safeParse(JSON.parse(line)).data?.step;
  } catch {
    return undefined;
  }
};

const run = async (
  { executable, timeout, signal, onStep }: Run,
  command: string,
  input: object,
) => {
  const timer = AbortSignal.timeout(timeout);
  const stop = AbortSignal.any([timer, ...(signal ? [signal] : [])]);
  const name = `${executable} managed ${command}`;

  const { stdout, stderr } = await capture([executable, 'managed', command], {
    env: { ...process.env, ...BACKEND_ONLY_ENVIRONMENT },
    input: JSON.stringify(input),
    signal: stop,
    onError: (line) => {
      const step = onStep && stepIn(line);

      if (step) onStep(step);
    },
  }).catch((error: unknown) => {
    throw new ManagedError(
      `${name} failed: ${error instanceof Error ? error.message : String(error)}. In a checkout, run bun run cli:build.`,
      'unavailable',
    );
  });

  if (stop.aborted) {
    throw new ManagedError(`${name} failed: ${ABORTED}`, timer.aborted ? 'timeout' : 'unavailable');
  }

  const reply = readReply(stdout);

  if (!reply) {
    throw new ManagedError(
      `${name} gave no answer.${stderr ? ` ${stderr.trim().slice(-500)}` : ''}`,
      'unavailable',
    );
  }

  if (reply.ok) return reply.result;

  throw new ManagedError(reply.error, 'refused');
};

const requests: { [C in ManagedCommand]: z.core.$ZodType<ManagedRequest<C>> } = ManagedRequests;
const results: { [C in ManagedCommand]: z.core.$ZodType<ManagedResult<C>> } = ManagedResults;

const call = async <C extends ManagedCommand>(
  executable: string,
  command: C,
  input: ManagedRequest<C>,
  signal?: AbortSignal,
  timeout = TIMEOUT_MS,
  onStep?: Run['onStep'],
): Promise<ManagedResult<C>> => {
  const sent = await run(
    { executable, timeout, signal, onStep },
    command,
    z.parse(requests[command], input),
  );

  const answer = z.safeParse(results[command], sent);

  if (!answer.success) {
    throw new ManagedError('The managed CLI returned an invalid answer.', 'unavailable');
  }

  return answer.data;
};

export const managedCli = (
  executable = cliExecutable(),
  { stopTimeout = STOP_TIMEOUT_MS }: { stopTimeout?: number } = {},
): ManagedCli => ({
  services: (sourceRepo, signal) => call(executable, 'services', { sourceRepo }, signal),
  prepare: (input, signal, onStep) =>
    call(
      executable,
      'prepare',
      input,
      signal,
      input.mode === 'vm' ? VM_BUILD_TIMEOUT_MS + TIMEOUT_MS : TIMEOUT_MS,
      onStep,
    ),
  start: (input, signal) => call(executable, 'start', input, signal),
  phone: (workspace, service, signal) => call(executable, 'phone', { workspace, service }, signal),
  status: (workspace, signal) => call(executable, 'status', { workspace }, signal, stopTimeout),
  stop: (workspace, signal) => call(executable, 'stop', { workspace }, signal, stopTimeout),
  remove: (workspace, signal) => call(executable, 'remove', { workspace }, signal, stopTimeout),
});

export const publishVm = (workspace: string, portRange: PortRange) =>
  call(cliExecutable(), 'publish', { workspace, portRange });

/** The provider visor picks for a repository, which visor decides rather than Visor. */
export const managedProvider = (
  sourceRepo: string,
  executable = cliExecutable(),
  signal?: AbortSignal,
) => call(executable, 'provider', { sourceRepo }, signal);
