import { getLogger } from '@logtape/logtape';
import type { PortRange } from '@visor/shared/network';
import { RequestError } from '@visor/shared/responses';
import { maskSecrets } from '@visor/shared/secret-text';
import {
  DEVVM_MISSING,
  VM_ACTION_LIMITS_MS,
  VM_LIMIT_MS,
  VmResults,
} from '@visor/shared/vms/vm-protocol';
import type {
  VmAction,
  VmCommand,
  VmHostPort,
  VmRequest,
  VmResult,
} from '@visor/shared/vms/vm-protocol';
import * as z from 'zod/mini';

import { capture } from '~/lib/processes/capture';
import { cliExecutable } from '~/server/cli/executable';
import { readReply } from '~/server/cli/reply';
import { BACKEND_ONLY_ENVIRONMENT } from '~/server/processes/environment';
import { which } from '~/server/processes/search-path';

import { lastWords } from './last-words';

const logger = getLogger(['visor', 'vms']);

const ACTION_TIMEOUT_MS: Partial<Record<VmAction, number>> = VM_ACTION_LIMITS_MS;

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
  timeout = VM_LIMIT_MS,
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

  const result = z.parse(results[command], parseReply(stdout, stderr));
  const warned = maskSecrets(stderr.trim());

  if (warned) logger.warning('devvm warned during vm {command}: {warned}', { command, warned });

  return result;
};

export const listVms = async (
  signal?: AbortSignal,
  {
    whole = false,
    folders = [],
    anyVersion = false,
  }: { whole?: boolean; folders?: string[]; anyVersion?: boolean } = {},
) => {
  if (!which('devvm')) throw new RequestError('invalid-request', DEVVM_MISSING);

  return call('list', { whole, folders, anyVersion }, VM_LIMIT_MS, signal);
};

export const findVm = async (folder: string, vms = listVms, signal?: AbortSignal) =>
  (await vms(signal, { folders: [folder] })).find((vm) => vm.folder === folder);

export const createVm = (input: VmRequest<'create'>, signal?: AbortSignal) =>
  call('create', input, VM_ACTION_LIMITS_MS.rebuild, signal);

export const actOnVm = <A extends VmAction>(
  action: A,
  folder: string,
  { confirmed = false, signal }: { confirmed?: boolean; signal?: AbortSignal } = {},
) => call(action, { folder, confirmed }, ACTION_TIMEOUT_MS[action] ?? VM_LIMIT_MS, signal);

export const openVmPorts = (folder: string, portRange: PortRange, signal?: AbortSignal) =>
  call('ports', { folder, portRange }, VM_LIMIT_MS, signal);

export const renewVmLogins = (folder: string, signal?: AbortSignal) =>
  call('logins', { folder, renews: true }, VM_LIMIT_MS, signal);

export const blockedHosts = (folder: string, signal?: AbortSignal) =>
  call('blocked', { folder }, VM_LIMIT_MS, signal);

export const allowHost = (folder: string, host: VmHostPort) => call('allow', { folder, ...host });

const SEND_TIMEOUT_MS = 10 * 60_000;

export const sendToVm = (input: VmRequest<'send'>, signal?: AbortSignal) =>
  call('send', input, SEND_TIMEOUT_MS, signal);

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
