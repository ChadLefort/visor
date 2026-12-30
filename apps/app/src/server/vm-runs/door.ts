import {
  LINK_CHAT_PATH,
  LINK_REPOSITORY_PATH,
  LINK_RUN_PATH,
  VmBundleRequestSchema,
  VmRequestSchema,
} from '@visor/shared/link/link';
import type { LinkMember, VmBundleRequest, VmRequest } from '@visor/shared/link/link';
import { parseRequest } from '@visor/shared/responses';

import { parseLinkedChatRequest } from '~/server/chats/linked-chats';
import type { VmChatFor } from '~/server/chats/vm-chats';
import { parseLinkedRunExec } from '~/server/orchestration/peer-exec';
import {
  parseLinkedRepository,
  parseLinkedRun,
  parseLinkedRunBundle,
} from '~/server/orchestration/peer-runs';

import type { VmRuns } from './vm-runs';

export const parseVmRequest = (input: unknown) =>
  parseRequest(VmRequestSchema, input, 'Send the VM and what to do in it.');

export const parseVmBundleRequest = (input: unknown) =>
  parseRequest(VmBundleRequestSchema, input, 'Send the VM and the run in it.');

type VmDoorOptions = {
  vmChatFor: VmChatFor;
  vmRuns: Pick<VmRuns, 'runFor' | 'execFor' | 'bundleFor' | 'repositoryFor'>;
};

export const createVmDoor = ({ vmChatFor, vmRuns }: VmDoorOptions) => ({
  vmFor: async (caller: LinkMember, { vm, path, body }: VmRequest) => {
    if (path === LINK_CHAT_PATH) {
      return vmChatFor(caller, { vm, request: parseLinkedChatRequest(body) });
    }

    if (path === LINK_RUN_PATH) return vmRuns.runFor(caller, vm, parseLinkedRun(body));

    return path === LINK_REPOSITORY_PATH
      ? vmRuns.repositoryFor(vm, parseLinkedRepository(body))
      : vmRuns.execFor(caller, vm, parseLinkedRunExec(body));
  },
  vmBundleFor: (caller: LinkMember, { vm, body }: VmBundleRequest) =>
    vmRuns.bundleFor(caller, vm, parseLinkedRunBundle(body)),
});

export type VmDoor = ReturnType<typeof createVmDoor>;
