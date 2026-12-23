import {
  FromVmBundleRequestSchema,
  FromVmRequestSchema,
  LINK_CHAT_PATH,
  LINK_CHATS_PATH,
  LINK_REPOSITORY_PATH,
  LINK_RUN_PATH,
  MAX_VM_HOPS,
} from '@visor/shared/link/link';
import type {
  FromVmBundleRequest,
  FromVmRequest,
  LinkMember,
  VmRequest,
} from '@visor/shared/link/link';
import { parseRequest, RequestError } from '@visor/shared/responses';
import * as z from 'zod/mini';

import { parseLinkedChatRequest } from '~/server/chats/linked-chats';
import type { LinkedChats } from '~/server/chats/linked-chats';
import { parseLinkedChatsAsk } from '~/server/chats/linked-from';
import { parseLinkedRunExec } from '~/server/orchestration/peer-exec';
import {
  parseLinkedRepository,
  parseLinkedRun,
  parseLinkedRunBundle,
} from '~/server/orchestration/peer-runs';
import type { PeerRuns } from '~/server/orchestration/peer-runs';
import type { VmDoor } from '~/server/vm-runs/door';

import { TOO_DEEP } from './records';
import type { OutsideRecords } from './records';

export const parseFromVm = (input: unknown) =>
  parseRequest(FromVmRequestSchema, input, 'Send the VM that asks and what it asks for.');

export const parseFromVmBundle = (input: unknown) =>
  parseRequest(FromVmBundleRequestSchema, input, 'Send the VM that asks and the run.');

type DoorOptions = {
  linkedChats: () => Pick<LinkedChats, 'chatFor' | 'chatsFor'>;
  peerRuns: Pick<PeerRuns, 'runFor' | 'execFor' | 'repositoryFor' | 'bundleFor'>;
  vmDoor: VmDoor;
  records: Pick<OutsideRecords, 'note'>;
};

const ActionSchema = z.object({ action: z.enum(['start', 'message']) });

const startsWork = (path: VmRequest['path'], body: unknown) =>
  path === LINK_CHAT_PATH || ActionSchema.safeParse(body).success;

type Asked = Omit<FromVmRequest, 'from'>;

export const createFromVmDoor = ({ linkedChats, peerRuns, vmDoor, records }: DoorOptions) => {
  const askVm = async (caller: LinkMember, asked: VmRequest, depth: number) => {
    if (startsWork(asked.path, asked.body)) await records.note(asked.vm, depth);

    return vmDoor.vmFor(caller, asked);
  };

  return {
    callFor: async (caller: LinkMember, { vm, hops: depth, path, body }: Asked) => {
      if (depth > MAX_VM_HOPS) throw new RequestError('invalid-request', TOO_DEEP);

      if (path === LINK_CHATS_PATH) {
        return linkedChats().chatsFor(caller, parseLinkedChatsAsk(body));
      }

      if (vm) return askVm(caller, { vm, path, body }, depth);

      if (path === LINK_CHAT_PATH) {
        return linkedChats().chatFor(caller, parseLinkedChatRequest(body));
      }

      if (path === LINK_RUN_PATH) return peerRuns.runFor(caller, parseLinkedRun(body));

      return path === LINK_REPOSITORY_PATH
        ? peerRuns.repositoryFor(parseLinkedRepository(body))
        : peerRuns.execFor(caller, parseLinkedRunExec(body));
    },
    callForBundle: (caller: LinkMember, { vm, body }: Omit<FromVmBundleRequest, 'from'>) =>
      vm
        ? vmDoor.vmBundleFor(caller, { vm, body })
        : peerRuns.bundleFor(caller, parseLinkedRunBundle(body)),
  };
};

export type FromVmDoor = ReturnType<typeof createFromVmDoor>;
