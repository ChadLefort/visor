import { getLogger } from '@logtape/logtape';
import { isArchived } from '@visor/shared/chats/archive';
import type { NewChatInput } from '@visor/shared/chats/chats';
import type { Ticket } from '@visor/shared/chats/ticket';
import type { CodeDirectory } from '@visor/shared/code/code';
import type { PortRange } from '@visor/shared/network';
import { repositoryName } from '@visor/shared/projects/project-groups';
import type { Project } from '@visor/shared/projects/projects';
import type { PlanningSource } from '@visor/shared/todos/planning';
import { pathInVm } from '@visor/shared/vms/in-vm';
import { runsInLabel } from '@visor/shared/vms/runs-in';

import type { OwnerPrincipal } from '~/server/auth/principal';
import { checkoutDirectory } from '~/server/cli/executable';
import { actOnVm, listVms } from '~/server/vms/vm-cli';
import { publishVm } from '~/server/workspaces/managed-cli';

import { createVmChatList } from './chat-list';
import type { VmChatList } from './chat-list';
import { createVmDeletion } from './deletion';
import { createVmFiles } from './files';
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
import { createRunsIn } from './runs-in';
import type { ReadUsage } from './shown-here';
import { createVmChatStarts } from './start';
import type { VmChatStarts } from './start';
import type { LinkPlanning } from './start-post';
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
  planningText: (source: PlanningSource, owner: OwnerPrincipal) => Promise<string>;
  projects: () => Promise<readonly Pick<Project, 'path' | 'vm'>[]>;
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
  leaveProjects: (vm: string) => Promise<void>;
  removeVm?: (folder: string) => Promise<unknown>;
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

type Tidying = { vms: typeof listVms; forgetGone: () => Promise<void> };

const tidy = (profile: string, { vms, forgetGone }: Tidying) =>
  Promise.all([forgetGonePasswords(profile, vms), forgetGone()]).then(
    () => {},
    (error: unknown) => {
      logger.warning('Couldn’t forget the passwords and ports of VMs that are gone: {error}', {
        error,
      });
    },
  );

type Chats = { list: VmChatList; guests: Guests; starts: VmChatStarts };

const pickUp = ({ list, guests, starts }: Chats) => {
  starts.resume().catch((error: unknown) => {
    logger.warning('Couldn’t carry on starting the chats of VMs: {error}', { error });
  });

  const resume = async () => {
    const open = (await list.all()).filter((chat) => !isArchived(chat));

    for (const vm of new Set(open.flatMap((chat) => chat.vm ?? []))) guests.resume(vm);
  };

  resume().catch((error: unknown) => {
    logger.warning('Couldn’t connect to the VMs with chats: {error}', { error });
  });
};

const createKnownChats = ({ list, guests, starts }: Chats) => {
  const all = async () => {
    const chats = await list.all();
    const made = new Set(chats.map(({ key }) => key));
    const starting = (await starts.all()).filter(({ key }) => !made.has(key));

    const known = chats.map((chat) => {
      const vmState = chat.vm && guests.stateOf(chat.vm);

      return vmState ? { ...chat, vmState } : chat;
    });

    return [...starting, ...known];
  };

  return {
    vmOf: async (key: string) => (await list.get(key))?.vm,
    vmHolding: list.vmHolding,
    holds: async (key: string) => ((await list.get(key)) ?? (await starts.get(key))) !== undefined,
    keys: async () => (await all()).map(({ key }) => key),
    listed: async () => {
      const chats = await all();

      return {
        open: chats.filter((chat) => !isArchived(chat)),
        archived: chats.filter(isArchived),
      };
    },
    directories: async () => directoriesOf((await list.all()).filter((chat) => !isArchived(chat))),
  };
};

export const createVmVisors = ({
  profile,
  ownKeys,
  capabilities,
  uploads,
  linkPlanning,
  planningText,
  projects,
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
  leaveProjects,
  removeVm = (folder) => actOnVm('remove', folder),
  pause = pauseFor,
}: Options) => {
  const { portsOf, forgetGone } = createVmPorts({ profile, owners: ports, vms });

  const served = publishInTurn({ vms, portsOf, publish });
  const files = createVmFiles(profile, uploads);

  const list = createVmChatList({ profile, ownKeys, changed, served, forgotten: files.forget });
  const made = createMadeWorktrees(profile);

  const removed = () => tidy(profile, { vms, forgetGone });

  const guests = createGuests({
    profile,
    visor: createVmPackage({ profile, checkout: checkoutDirectory() }),
    ports: portsOf,
    capabilities,
    open,
    follow: (vm, guest) => followChats(vm, guest, list),
    needed: async (vm) => (await list.chatsIn(vm)).some((chat) => !isArchived(chat)),
    pause,
    changed,
  });

  const starts = createVmChatStarts({
    profile,
    guests,
    list,
    made,
    files,
    addWorktree,
    linkPlanning,
    planningText,
    changed,
    discardWorktree: (worktree) => discardWorktree(worktree).then(removed),
  });

  pickUp({ list, guests, starts });

  const remove = createVmChatRemoval({
    profile,
    list,
    guests,
    made,
    usage,
    files,
    vms,
    starts,
    usedHere,
    retireWorktree: (worktree, how) => retireWorktree(worktree, how).then(removed),
  });

  return {
    start: starts.start,
    runsIn: createRunsIn({ projects, vms, vmHolding: list.vmHolding }),
    ...createKnownChats({ list, guests, starts }),
    ...createVmRequests({ list, guests, usage, files, starts, remove }),
    wake: async (vm: string) => {
      if ((await list.chatsIn(vm)).length) await guests.to(vm, { wakes: true });
    },
    deleteVm: createVmDeletion({
      profile,
      list,
      guests,
      vms,
      removeVm,
      startingIn: starts.startingIn,
      leaveProjects,
      removed,
    }),
    close: async () => {
      await guests.close();
      await starts.close();
    },
  };
};

export type VmVisors = ReturnType<typeof createVmVisors>;
