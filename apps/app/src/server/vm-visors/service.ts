import { getLogger } from '@logtape/logtape';
import { isArchived } from '@visor/shared/chats/archive';
import type { NewChatInput } from '@visor/shared/chats/chats';
import type { Ticket } from '@visor/shared/chats/ticket';
import type { CodeDirectory } from '@visor/shared/code/code';
import type { PortRange } from '@visor/shared/network';
import { repositoryName } from '@visor/shared/projects/project-groups';
import { pathInVm } from '@visor/shared/vms/in-vm';
import { runsInLabel } from '@visor/shared/vms/runs-in';

import { checkoutDirectory } from '~/server/cli/executable';
import { listVms } from '~/server/vms/vm-cli';
import { publishVm } from '~/server/workspaces/managed-cli';

import { createVmChatList } from './chat-list';
import type { VmChatList } from './chat-list';
import type { SentFiles } from './files';
import { followChats } from './follow';
import { openGuest } from './guest';
import type { OpenOptions } from './guest';
import { createGuests, pauseFor } from './guests';
import type { Guests } from './guests';
import { createMadeWorktrees } from './made-worktrees';
import type { MadeWorktree } from './made-worktrees';
import { createVmPackage } from './package';
import { forgetGonePasswords } from './passwords';
import { createVmChatRemoval } from './removal';
import { createVmRequests } from './requests';
import type { ReadUsage } from './shown-here';
import { createVmChatStarts } from './start';
import type { LinkPlanning } from './start';
import { createVmPorts } from './vm-ports';
import type { VmPorts } from './vm-ports';
import { discardVmWorktree, retireVmWorktree } from './worktree';

const logger = getLogger(['visor', 'vm-visors']);

type Options = {
  profile: string;
  ownKeys: () => Promise<ReadonlySet<string>>;
  capabilities: OpenOptions['capabilities'];
  uploads: SentFiles;
  linkPlanning: LinkPlanning;
  changed: () => void;
  usage: ReadUsage;
  addWorktree: (project: string, input: NewChatInput) => Promise<MadeWorktree>;
  discardWorktree?: typeof discardVmWorktree;
  retireWorktree?: typeof retireVmWorktree;
  ports: Parameters<typeof createVmPorts>[0]['owners'];
  open?: typeof openGuest;
  vms?: typeof listVms;
  publish?: (vm: string, portRange: PortRange) => Promise<unknown>;
  usedHere: () => Promise<readonly string[]>;
  pause?: typeof pauseFor;
};

const publishInTurn = ({
  vms,
  portsOf,
  publish,
}: Required<Pick<Options, 'vms' | 'publish'>> & { portsOf: VmPorts }) => {
  let publishing: Promise<unknown> = Promise.resolve();

  const open = async (vm: string) => {
    const name = (await vms()).find(({ folder }) => folder === vm)?.name;

    if (name) await publish(vm, await portsOf(name));
  };

  return (vm: string) => {
    publishing = publishing
      .then(() => open(vm))
      .catch((error: unknown) => {
        logger.warning('Couldn’t open the dev servers of the VM at {vm}: {error}', { vm, error });
      });
  };
};

const directoriesOf = (chats: readonly Ticket[]) => {
  const directories = new Map<string, CodeDirectory>();

  for (const { key, workspace, repository } of chats) {
    if (!workspace || directories.has(workspace)) continue;

    directories.set(workspace, {
      path: workspace,
      name: runsInLabel(pathInVm(workspace)),
      detail: repository ? repositoryName(repository) : 'Its own copy',
      terminal: key,
      ...(repository ? { mainCheckout: repository } : {}),
    });
  }

  return [...directories.values()];
};

const tidyPasswords = (profile: string, vms: typeof listVms) =>
  forgetGonePasswords(profile, vms).catch((error: unknown) => {
    logger.warning('Couldn’t forget the passwords of VMs that are gone: {error}', { error });
  });

type LeftOff = { list: VmChatList; guests: Guests; starts: ReturnType<typeof createVmChatStarts> };

const pickUp = ({ list, guests, starts }: LeftOff) => {
  starts.clearUnused().catch((error: unknown) => {
    logger.warning('Couldn’t take away a VM that was still being made: {error}', { error });
  });

  const resume = async () => {
    const open = (await list.all()).filter((chat) => !isArchived(chat));

    for (const vm of new Set(open.flatMap((chat) => chat.vm ?? []))) guests.resume(vm);
  };

  resume().catch((error: unknown) => {
    logger.warning('Couldn’t connect to the VMs with chats: {error}', { error });
  });
};

export const createVmVisors = ({
  profile,
  ownKeys,
  capabilities,
  uploads,
  linkPlanning,
  changed,
  usage,
  addWorktree,
  discardWorktree = discardVmWorktree,
  retireWorktree = retireVmWorktree,
  ports,
  open = openGuest,
  vms = listVms,
  publish = publishVm,
  usedHere,
  pause = pauseFor,
}: Options) => {
  const portsOf = createVmPorts({ profile, owners: ports, vms });

  const served = publishInTurn({ vms, portsOf, publish });
  const list = createVmChatList({ profile, ownKeys, changed, served });
  const made = createMadeWorktrees(profile);

  const removed = () => tidyPasswords(profile, vms);

  const guests = createGuests({
    profile,
    visor: createVmPackage({ profile, checkout: checkoutDirectory() }),
    ports: portsOf,
    capabilities,
    open,
    follow: (vm, guest) => followChats(vm, guest, list),
    needed: async (vm) => (await list.chatsIn(vm)).some((chat) => !isArchived(chat)),
    pause,
  });

  const starts = createVmChatStarts({
    guests,
    list,
    made,
    addWorktree,
    linkPlanning,
    uploads,
    discardWorktree: (worktree) => discardWorktree(worktree).then(removed),
  });

  pickUp({ list, guests, starts });

  const remove = createVmChatRemoval({
    profile,
    list,
    guests,
    made,
    usage,
    uploads,
    vms,
    startingIn: starts.startingIn,
    usedHere,
    retireWorktree: (worktree, how) => retireWorktree(worktree, how).then(removed),
  });

  return {
    doing: () => Object.fromEntries(guests.doing),
    start: starts.start,
    holds: async (key: string) => (await list.get(key)) !== undefined,
    vmOf: async (key: string) => (await list.get(key))?.vm,
    vmHolding: list.vmHolding,
    ...createVmRequests({ list, guests, usage, uploads, remove }),
    wake: async (vm: string) => {
      if ((await list.chatsIn(vm)).length) await guests.to(vm, { wakes: true });
    },
    removed,
    keys: async () => (await list.all()).map(({ key }) => key),
    listed: async () => {
      const all = await list.all();

      return {
        open: all.filter((chat) => !isArchived(chat)),
        archived: all.filter(isArchived),
      };
    },
    directories: async () => directoriesOf((await list.all()).filter((chat) => !isArchived(chat))),
    close: guests.close,
  };
};

export type VmVisors = ReturnType<typeof createVmVisors>;
