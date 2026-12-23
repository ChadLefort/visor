import { instanceHandle } from '@visor/shared/composer/mentions';
import { LINK_CHAT_PATH, LINK_CHATS_PATH, LINK_REPORT_PATH } from '@visor/shared/link/link';
import type { LinkMember } from '@visor/shared/link/link';
import { listedVms, machineOf, seenFrom, vmAt, vmHere } from '@visor/shared/link/vm-address';

import type { LinkService } from '~/server/link/service';

import { parseLinkedChatRequest, parseLinkedReport } from './linked-chats';
import type { LinkedChats } from './linked-chats';
import { parseLinkedChatsAsk } from './linked-from';
import type { VmChatFor } from './vm-chats';

type InstanceRouteOptions = {
  link: () => Pick<LinkService, 'view' | 'other' | 'ask' | 'askVmChat'>;
  self: () => Promise<LinkMember>;
  here: () => Pick<LinkedChats, 'chatsFor' | 'reportFor'> & { vmChatFor: VmChatFor };
};

type ChatPath = typeof LINK_CHAT_PATH | typeof LINK_CHATS_PATH | typeof LINK_REPORT_PATH;

export const createInstanceRoute = ({ link, self, here }: InstanceRouteOptions) => {
  const askHere = async (url: string, path: ChatPath, body: unknown) => {
    const caller = await self();

    if (path === LINK_CHATS_PATH) return here().chatsFor(caller, parseLinkedChatsAsk(body));

    if (path === LINK_REPORT_PATH) return here().reportFor(caller, parseLinkedReport(body));

    return here().vmChatFor(caller, {
      vm: vmAt(url)?.folder ?? '',
      request: parseLinkedChatRequest(body),
    });
  };

  return {
    other: (named: string): LinkMember | undefined => {
      const member = link().other(named);
      const at = vmAt(named);

      if (member) return member;

      const handle = instanceHandle(named.replace(/^@/, ''));

      const listed = link()
        .view()
        .vms?.find(({ url, name }) => (at ? url === named : instanceHandle(name) === handle));

      if (listed || !at) return listed;

      const [unlisted] = listedVms([at.folder]).map(vmHere);
      const machine = at.machine ? link().other(at.machine) : undefined;

      if (!at.machine) return unlisted;

      return unlisted && machine && seenFrom(unlisted, machine);
    },
    ask: async (url: string, path: ChatPath, body: unknown) => {
      const machine = machineOf(url);
      const vm = vmAt(url)?.folder;

      if (!machine) return askHere(url, path, body);

      return vm && path === LINK_CHAT_PATH
        ? link().askVmChat(machine, { vm, request: parseLinkedChatRequest(body) })
        : link().ask(machine, path, body);
    },
  };
};
