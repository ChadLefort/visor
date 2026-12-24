import type { PortRange } from '@visor/shared/network';
import { RequestError } from '@visor/shared/responses';
import { DEVVM_MISSING, VmResults } from '@visor/shared/vms/vm-protocol';
import type { VmAction, VmCommand, VmRequest, VmResult } from '@visor/shared/vms/vm-protocol';
import * as z from 'zod/mini';

import { capture } from '~/lib/processes/capture';
import { cliExecutable } from '~/server/cli/executable';
import { readReply } from '~/server/cli/reply';
import { BACKEND_ONLY_ENVIRONMENT } from '~/server/processes/environment';
import { which } from '~/server/processes/search-path';

import { lastWords } from './last-words';

// oxlint-disable-next-line visor/comments -- devvm builds its base image on first use
// Making a VM can build devvm's base image first, which takes many minutes the first time.
export const VM_BUILD_TIMEOUT_MS = 40 * 60_000;
const TIMEOUT_MS = 2 * 60_000;

const parseReply = (stdout: string, stderr = '') => {
  const reply = readReply(stdout);

  if (!reply) {
    throw new RequestError(
      'unavailable',
      `The visor CLI didn't answer about VMs. ${lastWords(stderr)}`.trim(),
    );
  }

  if (!reply.ok) throw new RequestError('invalid-request', reply.error);

  return reply.result;
};

const results: { [C in VmCommand]: z.core.$ZodType<VmResult<C>> } = VmResults;

const call = async <C extends VmCommand>(
  command: C,
  input: VmRequest<C>,
  timeout = TIMEOUT_MS,
  signal?: AbortSignal,
): Promise<VmResult<C>> => {
  const timer = AbortSignal.timeout(timeout);

  const { stdout, stderr } = await capture([cliExecutable(), 'vm', command], {
    env: { ...process.env, ...BACKEND_ONLY_ENVIRONMENT },
    input: JSON.stringify(input),
    signal: AbortSignal.any([timer, ...(signal ? [signal] : [])]),
  });

  signal?.throwIfAborted();

  if (timer.aborted) {
    throw new RequestError('unavailable', `devvm didn't finish in ${timeout / 60_000} minutes.`);
  }

  return z.parse(results[command], parseReply(stdout, stderr));
};

export const listVms = async (signal?: AbortSignal) => {
  if (!which('devvm')) throw new RequestError('invalid-request', DEVVM_MISSING);

  return call('list', {}, TIMEOUT_MS, signal);
};

export const createVm = (input: VmRequest<'create'>, signal?: AbortSignal) =>
  call('create', input, VM_BUILD_TIMEOUT_MS, signal);

export const actOnVm = <A extends VmAction>(action: A, folder: string, signal?: AbortSignal) =>
  call(action, { folder }, action === 'rebuild' ? VM_BUILD_TIMEOUT_MS : TIMEOUT_MS, signal);

export const openVmPorts = (folder: string, portRange: PortRange, signal?: AbortSignal) =>
  call('ports', { folder, portRange }, TIMEOUT_MS, signal);

export const giveVmLogins = (folder: string, signal?: AbortSignal) =>
  call('logins', { folder }, TIMEOUT_MS, signal);

// oxlint-disable-next-line visor/comments -- devvm desktop starts a stopped VM and its desktop first
// Opening a desktop can start the VM and its desktop first.
const DESKTOP_TIMEOUT_MS = 5 * 60_000;

const firstLine = async (stream: ReadableStream<Uint8Array>) => {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let text = '';

  while (!text.includes('\n')) {
    const { done, value } = await reader.read();

    if (done) break;

    text += decoder.decode(value, { stream: true });
  }

  reader.releaseLock();

  return text;
};

export const startDesktop = async (folder: string) => {
  const child = Bun.spawn([cliExecutable(), 'vm', 'desktop', JSON.stringify({ folder })], {
    env: { ...process.env, ...BACKEND_ONLY_ENVIRONMENT },
    stdin: 'pipe',
    stdout: 'pipe',
    stderr: 'ignore',
  });

  const timer = setTimeout(() => child.kill(), DESKTOP_TIMEOUT_MS);

  try {
    const desktop = VmResults.desktop.parse(parseReply(await firstLine(child.stdout)));

    return { desktop, exited: child.exited, stop: () => child.kill() };
  } catch (error) {
    child.kill();

    throw error;
  } finally {
    clearTimeout(timer);
  }
};
