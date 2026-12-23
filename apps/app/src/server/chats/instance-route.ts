import { instanceHandle, mentionInstances } from '@visor/shared/composer/mentions';
import { LINK_CHAT_PATH, LINK_CHATS_PATH, LINK_REPORT_PATH } from '@visor/shared/link/link';
import type { LinkMember } from '@visor/shared/link/link';
import { listedVms, machineOf, seenFrom, vmAt, vmHere } from '@visor/shared/link/vm-address';
import { RequestError } from '@visor/shared/responses';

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

const VM_WORD = / VM$/;

const shortNames = (name: string, machine: string | undefined) => {
  const on = machine ? ` on ${machine}` : '';
  const here = on && name.endsWith(on) ? name.slice(0, -on.length) : name;
  const plain = here.replace(VM_WORD, '');

  return [here, plain, `${plain}${on}`].map(instanceHandle);
};

const refusal = (name: string, usable: readonly LinkMember[]) => {
  const names = usable.map((each) => (vmAt(each.url) ? `"${each.name}"` : each.name));

  return new RequestError(
    'invalid-request',
    `No linked instance or VM is called ${name}. ${names.length ? `You can use: ${names.join(', ')}.` : 'Link it in Settings, Instances first.'}`,
  );
};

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

  const vmCalled = (name: string): LinkMember | undefined => {
    const handle = instanceHandle(name.replace(/^@/, ''));
    const vms = link().view().vms ?? [];

    const close = vms.filter((vm) => {
      const machine = vmAt(vm.url)?.machine;

      return shortNames(vm.name, machine && link().other(machine)?.name).includes(handle);
    });

    return (
      vms.find((vm) => instanceHandle(vm.name) === handle) ??
      (close.length === 1 ? close[0] : undefined)
    );
  };

  const vmOf = (address: string): LinkMember | undefined => {
    const at = vmAt(address);

    if (!at) return undefined;

    const listed = link()
      .view()
      .vms?.find(({ url }) => url === address);

    const [unlisted] = listedVms([at.folder]).map(vmHere);

    if (listed || !at.machine) return listed ?? unlisted;

    const machine = link().other(at.machine);

    return unlisted && machine && seenFrom(unlisted, machine);
  };

  const other = (url: string) => link().other(url) ?? vmOf(url);

  return {
    other,
    named: (name: string): LinkMember => {
      const found = other(name) ?? vmCalled(name);

      if (!found) throw refusal(name, mentionInstances(link().view()));

      return found;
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
