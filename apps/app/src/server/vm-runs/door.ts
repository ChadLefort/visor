import { randomUUID } from 'node:crypto';

import {
  LINK_CHAT_PATH,
  LINK_REPORT_PATH,
  LINK_REPOSITORY_PATH,
  LINK_RUN_PATH,
  VmBundleRequestSchema,
  VmRequestSchema,
} from '@visor/shared/link/link';
import type { LinkMember, VmBundleRequest, VmRequest } from '@visor/shared/link/link';
import { parseRequest } from '@visor/shared/responses';

import { handOffKey, parseLinkedChatRequest, parseLinkedReport } from '~/server/chats/linked-chats';
import type { VmChatFor } from '~/server/chats/vm-chats';
import { parseLinkedRunExec } from '~/server/orchestration/peer-exec';
import {
  parseLinkedRepository,
  parseLinkedRun,
  parseLinkedRunBundle,
} from '~/server/orchestration/peer-runs';
import type { OutsideWork } from '~/server/vm-outside/outside';
import type { OutsideRecords } from '~/server/vm-outside/records';

import type { VmRuns } from './vm-runs';

export const parseVmRequest = (input: unknown) =>
  parseRequest(VmRequestSchema, input, 'Send the VM and what to do in it.');

export const parseVmBundleRequest = (input: unknown) =>
  parseRequest(VmBundleRequestSchema, input, 'Send the VM and the run in it.');

export type VmDoorOptions = {
  vmChatFor: VmChatFor;
  vmRuns: Pick<VmRuns, 'runFor' | 'execFor' | 'bundleFor' | 'repositoryFor'>;
  outside: Pick<OutsideWork, 'reportInto' | 'bundleOutOf'>;
  records: Pick<OutsideRecords, 'sandbox'>;
};

const chatIn = async (
  { vmChatFor, records }: VmDoorOptions,
  caller: LinkMember,
  { vm, body }: VmRequest,
) => {
  const request = parseLinkedChatRequest(body);
  const { idempotencyKey = randomUUID(), sandboxed } = request;
  const asked = { ...request, idempotencyKey };
  const key = handOffKey(caller, asked);

  if (sandboxed && key && !request.continue) await records.sandbox(key);

  return vmChatFor(caller, { vm, request: asked });
};

const runIn = async (
  { vmRuns, records }: VmDoorOptions,
  caller: LinkMember,
  { vm, body }: VmRequest,
) => {
  const request = parseLinkedRun(body);
  const reply = await vmRuns.runFor(caller, vm, request);

  if (request.action === 'start' && request.sandboxed && 'key' in reply) {
    await records.sandbox(reply.key);
  }

  return reply;
};

export const createVmDoor = (options: VmDoorOptions) => ({
  vmFor: async (caller: LinkMember, asked: VmRequest) => {
    const { vmRuns, outside } = options;
    const { vm, path, body } = asked;

    if (path === LINK_CHAT_PATH) return chatIn(options, caller, asked);

    if (path === LINK_REPORT_PATH) return outside.reportInto(vm, caller, parseLinkedReport(body));

    if (path === LINK_RUN_PATH) return runIn(options, caller, asked);

    return path === LINK_REPOSITORY_PATH
      ? vmRuns.repositoryFor(vm, parseLinkedRepository(body))
      : vmRuns.execFor(caller, vm, parseLinkedRunExec(body));
  },
  vmBundleFor: async (caller: LinkMember, { vm, body }: VmBundleRequest) => {
    const request = parseLinkedRunBundle(body);

    return (
      (await options.outside.bundleOutOf(vm, caller, request)) ??
      options.vmRuns.bundleFor(caller, vm, request)
    );
  },
});

export type VmDoor = ReturnType<typeof createVmDoor>;
