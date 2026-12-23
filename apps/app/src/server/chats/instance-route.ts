import { instanceHandle, mentionInstances } from '@visor/shared/composer/mentions';
import {
  FROM_VM_PATHS,
  LINK_CHATS_PATH,
  LINK_REPORT_PATH,
  LINK_REPOSITORY_PATH,
  VM_PATHS,
} from '@visor/shared/link/link';
import type { FromVmPath, LinkedVm, LinkMember, VmPath } from '@visor/shared/link/link';
import { listedVms, machineOf, seenFrom, vmAt, vmHere } from '@visor/shared/link/vm-address';
import { RequestError } from '@visor/shared/responses';

import type { LinkService, PeerPath } from '~/server/link/service';
import { keepBundle } from '~/server/link/trade';
import type { LinkedRunBundleRequest } from '~/server/orchestration/linked-runs';
import { parseLinkedRepository } from '~/server/orchestration/peer-runs';
import type { PeerRuns } from '~/server/orchestration/peer-runs';
import type { FromVmDoor } from '~/server/vm-outside/door';
import type { VmDoor } from '~/server/vm-runs/door';

import { parseLinkedReport } from './linked-chats';
import type { LinkedChats } from './linked-chats';
import { parseLinkedChatsAsk } from './linked-from';

type InstancesHere = Pick<LinkedChats, 'chatsFor' | 'reportFor'> &
  VmDoor &
  FromVmDoor &
  Pick<PeerRuns, 'bundleFor' | 'repositoryFor'>;

type InstanceRouteOptions = {
  link: () => Pick<
    LinkService,
    | 'view'
    | 'other'
    | 'ask'
    | 'askVm'
    | 'askFromVm'
    | 'fetchRunBundle'
    | 'fetchVmBundle'
    | 'fetchFromVmBundle'
  >;
  self: () => Promise<LinkMember>;
  here: () => InstancesHere;
};

export type AskingVm = { vm: LinkedVm; hops: number };

const isVmPath = (path: PeerPath): path is VmPath => VM_PATHS.some((each) => each === path);

export const isFromVmPath = (path: PeerPath): path is FromVmPath =>
  FROM_VM_PATHS.some((each) => each === path);

export const NOT_FROM_VM = 'A VM can’t ask another instance for that.';

const VM_WORD = / VM$/;

const shortNames = (name: string, machine: string | undefined) => {
  const on = machine ? ` on ${machine}` : '';
  const here = on && name.endsWith(on) ? name.slice(0, -on.length) : name;
  const plain = here.replace(VM_WORD, '');

  return [here, plain, `${plain}${on}`].map(instanceHandle);
};

export const calledIn = (
  members: readonly LinkMember[],
  name: string,
  nameAt: (machine: string) => string | undefined,
): LinkMember | undefined => {
  const handle = instanceHandle(name.replace(/^@/, ''));

  const close = members.filter((member) => {
    const machine = vmAt(member.url)?.machine;

    return shortNames(member.name, machine ? nameAt(machine) : undefined).includes(handle);
  });

  return (
    members.find((member) => instanceHandle(member.name) === handle) ??
    (close.length === 1 ? close[0] : undefined)
  );
};

export const refusal = (
  name: string,
  usable: readonly LinkMember[],
  none = 'Link it in Settings, Instances first.',
) => {
  const names = usable.map((each) => (vmAt(each.url) ? `"${each.name}"` : each.name));

  return new RequestError(
    'invalid-request',
    `No linked instance or VM is called ${name}. ${names.length ? `You can use: ${names.join(', ')}.` : none}`,
  );
};

const createFromVm = ({ link, here }: Pick<InstanceRouteOptions, 'link' | 'here'>) => ({
  askFrom: async ({ vm: from, hops }: AskingVm, url: string, path: PeerPath, body: unknown) => {
    if (!isFromVmPath(path)) throw new RequestError('invalid-request', NOT_FROM_VM);

    const machine = machineOf(url);
    const vm = vmAt(url)?.folder;
    const asked = { hops, path, body, ...(vm ? { vm } : {}) };

    return machine
      ? link().askFromVm(machine, { ...asked, from })
      : here().callFor(vmHere(from), asked);
  },
  fetchFrom: async (from: LinkedVm, url: string, request: LinkedRunBundleRequest, dest: string) => {
    const machine = machineOf(url);
    const vm = vmAt(url)?.folder;
    const asked = { body: request, ...(vm ? { vm } : {}) };

    return machine
      ? link().fetchFromVmBundle(machine, { ...asked, from }, dest)
      : keepBundle(await here().callForBundle(vmHere(from), asked), dest);
  },
});

export const createInstanceRoute = ({ link, self, here }: InstanceRouteOptions) => {
  const askHere = async (vm: string | undefined, path: PeerPath, body: unknown) => {
    const caller = await self();

    if (path === LINK_CHATS_PATH) return here().chatsFor(caller, parseLinkedChatsAsk(body));

    if (!vm && path === LINK_REPORT_PATH) return here().reportFor(caller, parseLinkedReport(body));

    if (!vm && path === LINK_REPOSITORY_PATH) {
      return here().repositoryFor(parseLinkedRepository(body));
    }

    if (!vm) throw new RequestError('invalid-request', 'That isn’t another instance.');

    return here().vmFor(caller, { vm, path, body });
  };

  const vmCalled = (name: string) =>
    calledIn(link().view().vms ?? [], name, (machine) => link().other(machine)?.name);

  const { askFrom, fetchFrom } = createFromVm({ link, here });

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
    ask: async (url: string, path: PeerPath, body: unknown, from?: AskingVm): Promise<unknown> => {
      if (from) return askFrom(from, url, path, body);

      const machine = machineOf(url);
      const vm = vmAt(url)?.folder;

      if (!machine) return askHere(vm, path, body);

      return vm && isVmPath(path)
        ? link().askVm(machine, { vm, path, body })
        : link().ask(machine, path, body);
    },
    fetchBundle: async (
      url: string,
      request: LinkedRunBundleRequest,
      dest: string,
      from?: LinkedVm,
    ) => {
      if (from) return fetchFrom(from, url, request, dest);

      const machine = machineOf(url);
      const vm = vmAt(url)?.folder;

      if (machine) {
        return vm
          ? link().fetchVmBundle(machine, { vm, body: request }, dest)
          : link().fetchRunBundle(machine, request, dest);
      }

      const caller = await self();

      return keepBundle(
        vm
          ? await here().vmBundleFor(caller, { vm, body: request })
          : await here().bundleFor(caller, request),
        dest,
      );
    },
  };
};

export type InstanceRoute = ReturnType<typeof createInstanceRoute>;
