import { resolve } from 'node:path';

import { getLogger } from '@logtape/logtape';
import { TicketSchema } from '@visor/shared/chats/ticket';
import type { Ticket } from '@visor/shared/chats/ticket';
import { defaultWorktreeDirectory } from '@visor/shared/projects/projects';
import { isTaskKey } from '@visor/shared/tasks/local-tasks';
import { pathInVm } from '@visor/shared/vms/in-vm';
import { vmHolds } from '@visor/shared/vms/vm-holds';

import { clip } from '~/server/chats/text';
import type { OutsideWork } from '~/server/vm-outside/outside';

import { vmChatsPath } from './paths';
import { createSavedMap } from './saved';
import { placedHere } from './shown-here';
import type { Granted, StartedBy, VmSide } from './shown-here';

const logger = getLogger(['visor', 'vm-visors']);

type Options = {
  profile: string;
  ownKeys: () => Promise<ReadonlySet<string>>;
  outside: Pick<OutsideWork, 'ready' | 'side'>;
  changed: () => void;
  served: (vm: string) => void;
  forgotten: (keys: readonly string[]) => Promise<void>;
  movedOn: (key: string) => void;
};

// oxlint-disable-next-line visor/comments -- where Visor 0.3.0 and older put a VM's worktrees
// The place beside the clone can go together with the check in deletion.ts.
const holding = (vms: readonly string[], path: string) =>
  vms
    .filter((vm) => vmHolds(vm, path) || vmHolds(defaultWorktreeDirectory(vm), path))
    .toSorted((a, b) => b.length - a.length)[0];

const createSavedChats = (path: string) => {
  const { entries: chats, loaded: read, save } = createSavedMap(path, TicketSchema);

  const loaded = read.then(() => {
    for (const [key, chat] of chats) {
      if (isTaskKey(key) && chat.key === key && chat.vm) continue;

      chats.delete(key);
      logger.warning('Dropped a saved VM chat with an unusable key or VM: {key}', { key });
    }
  });

  return { chats, loaded, save };
};

const createStartedBy = (chats: ReadonlyMap<string, Ticket>) => {
  const expected = new Map<string, StartedBy>();

  return {
    expect: (key: string, by: StartedBy) => {
      expected.set(key, by);
    },
    listed: (key: string) => {
      expected.delete(key);
    },
    of: ({ key, origin }: Parameters<VmSide['startedBy']>[0]): StartedBy =>
      expected.get(key) ?? chats.get(key) ?? (origin === 'agent' ? { origin } : {}),
  };
};

const MOST_CHATS = 5000;

const createRefusals = () => {
  const refused = new Set<string>();

  return (vm: string, key: string) => {
    if (refused.has(vm)) return;

    refused.add(vm);
    logger.warning(
      'The VM at {vm} listed {key}, which isn’t a chat of its own or is one too many.',
      { vm, key: clip(key, 100) },
    );
  };
};

const ownTickets = (
  listed: readonly Ticket[],
  { elsewhere }: VmSide,
  kept: readonly Ticket[],
  refuse: (key: string) => void,
) => {
  const known = new Set(kept.map(({ key }) => key));

  return listed.filter(({ key }) => {
    if (isTaskKey(key) && !elsewhere(key) && (known.has(key) || known.size < MOST_CHATS)) {
      known.add(key);

      return true;
    }

    refuse(key);

    return false;
  });
};

const vmsOf = (chats: ReadonlyMap<string, Ticket>) => [
  ...new Set([...chats.values()].flatMap((chat) => chat.vm ?? [])),
];

type Grants = ReadonlyMap<string, Granted>;

const createOwnChats = (
  { ownKeys, outside }: Pick<Options, 'ownKeys' | 'outside'>,
  { chats, loaded }: Pick<ReturnType<typeof createSavedChats>, 'chats' | 'loaded'>,
  refuse: ReturnType<typeof createRefusals>,
) => {
  let own: ReadonlySet<string> = new Set();
  let grants: Grants = new Map();
  let readGrants = async () => grants;

  return {
    has: (key: string) => own.has(key),
    granted: (key: string) => grants.get(key),
    showGrants: (read: () => Promise<Grants>) => {
      readGrants = read;
    },
    ready: async () => {
      await loaded;
      await outside.ready();
      own = await ownKeys();
      grants = await readGrants();

      for (const [key, chat] of chats) {
        if (!own.has(key)) continue;

        chats.delete(key);
        refuse(chat.vm ?? '', key);
      }
    },
  };
};

type SideOptions = Pick<Options, 'outside'> & {
  ownHas: (key: string) => boolean;
  startedBy: VmSide['startedBy'];
  granted: VmSide['granted'];
};

const createSides = (
  chats: ReadonlyMap<string, Ticket>,
  { ownHas, startedBy, granted, outside }: SideOptions,
) => {
  const chatsIn = (vm: string) => [...chats.values()].filter((chat) => chat.vm === vm);

  const projectOf = (vm: string) =>
    chatsIn(vm).find(({ repository }) => repository && !holding([vm], repository))?.repository;

  const servicesIn = (vm: string) => chatsIn(vm).flatMap((chat) => chat.services ?? []);

  const side = (vm: string, project = projectOf(vm)): VmSide => ({
    vm,
    project,
    directory: (named) => {
      const directory = resolve(pathInVm(named));

      return holding([vm, ...vmsOf(chats)], directory) === vm ? directory : undefined;
    },
    startedBy,
    granted,
    elsewhere: (key) => ownHas(key) || (chats.get(key)?.vm ?? vm) !== vm,
    outside: outside.side(vm),
  });

  return { chatsIn, projectOf, servicesIn, side };
};

const movedOnIn = (next: readonly Ticket[], chats: ReadonlyMap<string, Ticket>) =>
  next.filter(({ key, stage, status }) => {
    const kept = chats.get(key);

    return kept && (kept.stage !== stage || (kept.status !== status && status === 'completed'));
  });

export const createVmChatList = ({
  profile,
  changed,
  served,
  forgotten,
  movedOn,
  ...options
}: Options) => {
  const saved = createSavedChats(vmChatsPath(profile));
  const { chats, loaded, save } = saved;
  const startedBy = createStartedBy(chats);
  const refuse = createRefusals();
  const own = createOwnChats(options, saved, refuse);
  const removed = new Set<string>();

  const readyToRead = async () => {
    await loaded;

    if (chats.size) await own.ready();
  };

  const { chatsIn, projectOf, servicesIn, side } = createSides(chats, {
    ownHas: own.has,
    startedBy: startedBy.of,
    granted: own.granted,
    outside: options.outside,
  });

  const keep = async (vm: string, tickets: readonly Ticket[], project?: string) => {
    await own.ready();

    const here = side(vm, project);
    const listed = tickets.filter(({ key }) => !removed.has(key));

    const next = ownTickets(listed, here, chatsIn(vm), (key) => refuse(vm, key)).map((ticket) =>
      placedHere(ticket, here),
    );

    if (next.every((ticket) => Bun.deepEquals(ticket, chats.get(ticket.key)))) return;

    const before = servicesIn(vm);

    const moved = movedOnIn(next, chats);

    for (const ticket of next) {
      chats.set(ticket.key, ticket);
      startedBy.listed(ticket.key);
    }

    if (!Bun.deepEquals(before, servicesIn(vm))) served(vm);

    changed();
    await save();

    for (const { key } of moved) movedOn(key);
  };

  return {
    expect: (key: string, by: StartedBy) => {
      removed.delete(key);
      startedBy.expect(key, by);
    },
    showGrants: own.showGrants,
    keep,
    side,
    projectOf,
    chatsIn: async (vm: string) => {
      await readyToRead();

      return chatsIn(vm);
    },
    all: async () => {
      await readyToRead();

      return [...chats.values()];
    },
    get: async (key: string) => {
      await loaded;

      if (chats.has(key)) await own.ready();

      return chats.get(key);
    },
    vmHolding: async (directory: string) => {
      await readyToRead();

      return holding(vmsOf(chats), directory);
    },
    forget: async (keys: readonly string[]) => {
      if (!keys.length) return;

      for (const key of keys) {
        chats.delete(key);
        removed.add(key);
      }

      changed();
      await Promise.all([save(), forgotten(keys)]);
    },
  };
};

export type VmChatList = ReturnType<typeof createVmChatList>;
