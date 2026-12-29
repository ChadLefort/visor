import { getLogger } from '@logtape/logtape';
import { isArchived } from '@visor/shared/chats/archive';
import type { NewChatInput } from '@visor/shared/chats/chats';
import type { Ticket } from '@visor/shared/chats/ticket';
import type { CodeDirectory } from '@visor/shared/code/code';
import type { PortRange } from '@visor/shared/network';
import { repositoryName } from '@visor/shared/projects/project-groups';
import type { Project } from '@visor/shared/projects/projects';
import { RequestError } from '@visor/shared/responses';
import type { PlanningSource } from '@visor/shared/todos/planning';
import { pathInVm } from '@visor/shared/vms/in-vm';
import { runsInLabel } from '@visor/shared/vms/runs-in';

import type { OwnerPrincipal } from '~/server/auth/principal';
import { buildableCheckout } from '~/server/cli/executable';
import { standingOf } from '~/server/orchestration/run-news';
import type { ProjectFiles } from '~/server/project-files/giving';
import { createNews } from '~/server/runtime/news';
import type { ReadSettings } from '~/server/settings/repository';
import type { ResponseUsed, VmWork } from '~/server/usage-history/service';
import type { TicketWork } from '~/server/vm-branches/work';
import { createModelCallAnswers } from '~/server/vm-models/answer-calls';
import type { ModelCallAnswers } from '~/server/vm-models/answer-calls';
import type { OutsideWork } from '~/server/vm-outside/outside';
import type { TicketGrants } from '~/server/vm-tickets/grants';
import { createVmTickets } from '~/server/vm-tickets/tickets';
import type { VmTickets } from '~/server/vm-tickets/tickets';
import { actOnVm, listVms } from '~/server/vms/vm-cli';
import { publishVm } from '~/server/workspaces/managed-cli';

import { createVmChatList } from './chat-list';
import type { VmChatList } from './chat-list';
import { createVmCronRuns } from './cron-runs';
import { createVmDeletion } from './deletion';
import { createVmFiles } from './files';
import type { SentFiles } from './files';
import { followVm } from './follow';
import { ticketIn } from './forward';
import { openGuest, VM_DELETED } from './guest';
import type { Guest, OpenOptions } from './guest';
import { createGuests, pauseFor } from './guests';
import type { Guests } from './guests';
import { keepLaunched } from './launches';
import { createVmLinkedChats } from './linked-chats';
import { createListedVms } from './listed-vms';
import type { ListedVms } from './listed-vms';
import { createMadeWorktrees } from './made-worktrees';
import type { MadeWorktree } from './made-worktrees';
import type { MemoryProject } from './owner-memory';
import { createOwnerProfile } from './owner-profile';
import type { OwnerProfile, OwnerSources } from './owner-profile';
import { createVmPackage } from './package';
import { createPassing } from './passing';
import { forgetGonePasswords } from './passwords';
import { createVmChatRemoval } from './removal';
import { createVmRequests } from './requests';
import { createRunsIn } from './runs-in';
import type { ReadUsage } from './shown-here';
import { createVmChatStarts } from './start';
import type { VmChatStarts } from './start';
import type { LinkPlanning } from './start-post';
import { createVmTurns } from './turns';
import { createUndelivered } from './undelivered';
import { createVmPorts } from './vm-ports';
import type { VmPorts } from './vm-ports';
import { createVmWatch } from './watch-vms';
import { discardVmWorktree, retireVmWorktree } from './worktree';

const logger = getLogger(['visor', 'vm-visors']);

type Options = {
  profile: string;
  ownKeys: () => Promise<ReadonlySet<string>>;
  capabilities: OpenOptions['capabilities'];
  owner: OwnerSources;
  uploads: SentFiles;
  linkPlanning: LinkPlanning;
  planningText: (source: PlanningSource, owner: OwnerPrincipal) => Promise<string>;
  projects: () => Promise<readonly (MemoryProject & Pick<Project, 'vm'>)[]>;
  changed: () => void;
  vmsChanged: () => void;
  usage: ReadUsage;
  modelCalls: Omit<Parameters<typeof createModelCallAnswers>[0], 'count'> & {
    count: (chat: Ticket | VmWork, used: ResponseUsed) => Promise<void>;
  };
  outside: OutsideWork;
  tickets: { grants: TicketGrants; work: TicketWork; readSettings: ReadSettings };
  projectFiles: ProjectFiles;
  addWorktree: (project: string, input: NewChatInput) => Promise<MadeWorktree>;
  ports: Parameters<typeof createVmPorts>[0]['owners'];
  usedHere: () => Promise<readonly string[]>;
  leaveProjects: (vm: string) => Promise<void>;
  passed: {
    working: () => Promise<readonly string[]>;
    heardAsks: (vm: string, guest: Guest) => void;
    opened: (vm: string, guest: Guest) => Promise<void>;
    gone: (vm: string) => Promise<void>;
  };
};

export type Outside = {
  open: typeof openGuest;
  vms: typeof listVms;
  publish: (vm: string, portRange: PortRange) => Promise<unknown>;
  discardWorktree: typeof discardVmWorktree;
  retireWorktree: typeof retireVmWorktree;
  removeVm: (folder: string) => Promise<unknown>;
  pause: typeof pauseFor;
  watch: typeof createVmWatch;
};

const OUTSIDE: Outside = {
  open: openGuest,
  vms: listVms,
  publish: publishVm,
  discardWorktree: discardVmWorktree,
  retireWorktree: retireVmWorktree,
  removeVm: (folder) => actOnVm('remove', folder),
  pause: pauseFor,
  watch: createVmWatch,
};

const publishInTurn = ({
  vms,
  portsOf,
  publish,
}: Pick<Outside, 'vms' | 'publish'> & { portsOf: VmPorts }) => {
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

type Chats = {
  list: VmChatList;
  guests: Guests;
  starts: VmChatStarts;
  isDeleted: (vm: string) => boolean;
};

type ConnectionOptions = Pick<OpenOptions, 'profile' | 'ports' | 'capabilities'> & {
  owner: OwnerProfile;
} & Pick<Outside, 'open' | 'pause' | 'watch'> &
  Pick<Options, 'changed' | 'passed' | 'projectFiles'> &
  Pick<Chats, 'list'> & {
    modelCalls: ModelCallAnswers;
    listed: ListedVms;
    listAgain: () => void;
    opened: (vm: string) => void;
  };

const createConnections = ({
  list,
  listed,
  listAgain,
  open,
  opened,
  passed,
  projectFiles,
  modelCalls,
  watch,
  ...options
}: ConnectionOptions) => {
  const connect = async () => {
    try {
      const chats = (await list.all()).filter((chat) => !isArchived(chat));

      const used = chats.flatMap((chat) => chat.vm ?? []);

      for (const vm of new Set([...used, ...(await passed.working())])) guests.resume(vm);
    } catch (error) {
      logger.warning('Couldn’t connect to the VMs with chats: {error}', { error });
    }
  };

  const busy = async (vm: string) =>
    (await list.chatsIn(vm)).some(({ status }) => status === 'running') ||
    (await passed.working()).includes(vm);

  const watching = watch(() => {
    void connect();
    listAgain();
  });

  const guests = createGuests({
    ...options,
    busy,
    visor: createVmPackage({ profile: options.profile, checkout: buildableCheckout() }),
    open: async (vm, asked) => {
      watching.start();

      const guest = await open(vm, asked).catch(async (error: unknown) => {
        if (error instanceof RequestError && error.code === 'not-found') {
          listAgain();
          await passed.gone(vm);
        }

        throw error;
      });

      if (listed.isNew(vm)) listAgain();

      await passed.opened(vm, guest).catch((error: unknown) => {
        logger.warning('Couldn’t read what the VM at {vm} is owed: {error}', { vm, error });
      });

      opened(vm);

      return guest;
    },
    follow: async (vm, guest) => {
      const left = options.owner.follow(vm, guest.request);
      const leftFiles = projectFiles.follow(vm, guest);
      const gone = new AbortController();

      void keepLaunched(vm, { busy, pause: pauseFor, signal: gone.signal });

      try {
        await followVm(vm, guest, list, {
          memory: (data) => options.owner.heardMemory(vm, guest.request, data),
          asks: () => passed.heardAsks(vm, guest),
          modelCalls: () => modelCalls.hear(vm, guest, gone.signal),
        });
      } finally {
        gone.abort();
        left();
        leftFiles();
      }
    },
    needed: async (vm) =>
      (await list.chatsIn(vm)).some((chat) => !isArchived(chat)) ||
      (await passed.working()).includes(vm),
  });

  return {
    guests,
    connect,
    watchVms: watching.start,
    disconnect: async () => {
      watching.close();
      options.owner.close();
      await Promise.all([modelCalls.close(), guests.close()]);
    },
  };
};

const lostItsVm = ({ vm, status }: Ticket, isDeleted: Chats['isDeleted']) =>
  vm !== undefined && status === 'running' && isDeleted(vm);

const stoppedByDeletion = (chat: Ticket): Ticket => ({
  ...chat,
  status: 'stopped',
  failure: { message: VM_DELETED, at: chat.updatedAt },
});

const createKnownChats = ({ list, guests, starts, isDeleted }: Chats) => {
  const all = async () => {
    const chats = await list.all();
    const made = new Set(chats.map(({ key }) => key));
    const starting = (await starts.all()).filter(({ key }) => !made.has(key));

    const known = chats.map((chat) => {
      if (lostItsVm(chat, isDeleted)) return stoppedByDeletion(chat);

      const vmState = chat.vm && guests.stateOf(chat.vm);

      return vmState ? { ...chat, vmState } : chat;
    });

    return [...starting, ...known];
  };

  return {
    vmOf: async (key: string) => (await list.get(key))?.vm,
    chatInVm: list.get,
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

const createListAgain = (listed: Pick<ReturnType<typeof createListedVms>, 'readAgain'>) => () => {
  listed.readAgain().catch((error: unknown) => {
    logger.warning('Couldn’t list the VMs: {error}', { error });
  });
};

const answerModelCalls = (
  options: Options['modelCalls'],
  list: Pick<VmChatList, 'get' | 'projectOf'>,
) =>
  createModelCallAnswers({
    ...options,
    count: async ({ vm, chat: key, ...used }) => {
      const chat = key === undefined ? undefined : await list.get(key);

      await options.count(chat?.vm === vm ? chat : { vm, project: list.projectOf(vm) }, used);
    },
  });

const refusingModels = (
  requireRunnable: OwnerSources['models']['requireRunnable'],
  options: Parameters<typeof createVmChatStarts>[0],
): VmChatStarts => {
  const starts = createVmChatStarts(options);

  return {
    ...starts,
    start: async (input, context) => {
      await requireRunnable(input.agent);

      return starts.start(input, context);
    },
  };
};

type Opened = {
  catchUp: (vm: string) => Promise<void>;
  starts: Pick<VmChatStarts, 'sendKept'>;
  list: Pick<VmChatList, 'chatsIn'>;
  serve: (vm: string) => void;
};

const carryOnIn = (vm: string, { catchUp, starts, list, serve }: Opened) => {
  catchUp(vm).catch((error: unknown) => {
    logger.warning('Couldn’t bring back what the VM at {vm} still has: {error}', { vm, error });
  });

  starts.sendKept(vm).catch((error: unknown) => {
    logger.warning('Couldn’t send what was kept for the VM at {vm}: {error}', { vm, error });
  });

  void list.chatsIn(vm).then((chats) => {
    if (chats.some(({ services }) => services?.length)) serve(vm);
  });
};

type PartsOptions = Options & Outside & { vmTickets: () => Pick<VmTickets, 'movedOn' | 'catchUp'> };

type ListingOptions = Pick<PartsOptions, 'profile' | 'vms' | 'vmsChanged' | 'changed'>;

const createListing = (options: ListingOptions, watch: () => void) => {
  const { profile, vms } = options;
  const news = createNews();

  const changed = () => {
    options.changed();
    news.tell();
  };

  const listed = createListedVms({
    profile,
    vms,
    watch,
    changed: () => {
      options.vmsChanged();
      changed();
    },
  });

  return {
    news,
    listed,
    listAgain: createListAgain(listed),
    changed,
  };
};

const createParts = ({ profile, vms, discardWorktree, ...options }: PartsOptions) => {
  const { portsOf, forgetGone } = createVmPorts({ profile, owners: options.ports, vms });

  const files = createVmFiles(profile, options.uploads);
  const made = createMadeWorktrees(profile);
  const undelivered = createUndelivered(profile);

  const { news, listed, listAgain, changed } = createListing({ ...options, profile, vms }, () =>
    connections.watchVms(),
  );

  const serve = publishInTurn({ vms, portsOf, publish: options.publish });

  const removed = (vm: string) => {
    listed.remove(vm);
    listAgain();

    return tidy(profile, { vms, forgetGone });
  };

  const list = createVmChatList({
    profile,
    ownKeys: options.ownKeys,
    outside: options.outside,
    changed,
    served: serve,
    forgotten: async (keys) => {
      const kept = [files, undelivered, options.outside, options.tickets.grants];

      await Promise.all(kept.map((each) => each.forget(keys)));
    },
    movedOn: (key) => void options.vmTickets().movedOn(key),
  });

  const owner = createOwnerProfile({
    ...options.owner,
    profile,
    list,
    projects: options.projects,
    outside: options.outside,
  });

  const connections = createConnections({
    profile,
    modelCalls: answerModelCalls(options.modelCalls, list),
    ports: portsOf,
    capabilities: options.capabilities,
    owner,
    list,
    open: options.open,
    pause: options.pause,
    changed,
    passed: options.passed,
    projectFiles: options.projectFiles,
    watch: options.watch,
    listed,
    listAgain,
    opened: (vm) => carryOnIn(vm, { catchUp: options.vmTickets().catchUp, starts, list, serve }),
  });

  const starts = refusingModels(options.owner.models.requireRunnable, {
    profile,
    guests: connections.guests,
    list,
    made,
    files,
    undelivered,
    outside: options.outside,
    ownerProfile: owner,
    addWorktree: options.addWorktree,
    linkPlanning: options.linkPlanning,
    planningText: options.planningText,
    changed,
    discardWorktree: (worktree) => discardWorktree(worktree).then(() => removed(worktree.path)),
  });

  const isDeleted = (vm: string) => listed.lacks(vm) && !connections.guests.ready(vm);

  return {
    ...connections,
    isDeleted,
    files,
    list,
    listed,
    made,
    news,
    owner,
    removed,
    starts,
    undelivered,
  };
};

const isMessage = ({ method, url }: Request) =>
  method === 'POST' && ticketIn(new URL(url).pathname) !== undefined;

export const createVmVisors = (given: Options & Partial<Outside>) => {
  const options = { ...OUTSIDE, ...given };

  const { profile, projects, usage, vms, usedHere, retireWorktree, removeVm, leaveProjects } =
    options;

  const parts = createParts({ ...options, vmTickets: () => tickets });

  const tickets = createVmTickets({ ...options, ...parts, ...options.tickets });

  const { guests, connect, disconnect, files, list, made, removed, starts } = parts;

  starts.resume().catch((error: unknown) => {
    logger.warning('Couldn’t carry on starting the chats of VMs: {error}', { error });
  });

  void connect();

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
    bringLast: tickets.bringLast,
    retireWorktree: (worktree, how) =>
      retireWorktree(worktree, how).then(() => removed(worktree.path)),
  });

  const runsIn = createRunsIn({ projects, vms, vmHolding: list.vmHolding, ...options.tickets });
  const known = createKnownChats(parts);
  const requests = createVmRequests({ list, guests, usage, files, starts, remove });
  const { readAwake, ...turns } = createVmTurns({ ...parts, forward: requests.forward });

  return {
    start: starts.start,
    tickets,
    projectFiles: options.projectFiles,
    runsIn,
    crons: createVmCronRuns({ ...parts, profile, runsIn, holds: known.holds }),
    ...known,
    ...requests,
    forward: async (request: Request, key: string) => {
      await options.outside.heardIn(request, key);

      const vm = isMessage(request) && (await list.get(key))?.vm;

      if (vm) await parts.owner.beforeMessage(vm);

      return tickets.passOn(request, key, () => requests.forward(request, key));
    },
    placesChanged: parts.owner.placesChanged,
    ...turns,
    linked: createVmLinkedChats({
      ...parts,
      readAwake,
      requireRunnable: options.owner.models.requireRunnable,
    }),
    standings: {
      news: parts.news,
      of: async (key: string) => {
        const chat = await list.get(key);

        if (!chat) return undefined;

        return standingOf(lostItsVm(chat, parts.isDeleted) ? stoppedByDeletion(chat) : chat);
      },
    },
    passing: createPassing(parts),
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
      await disconnect();
      await starts.close();
    },
  };
};

export type VmVisors = ReturnType<typeof createVmVisors>;
