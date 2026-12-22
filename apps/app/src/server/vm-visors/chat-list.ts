import { resolve } from 'node:path';

import { getLogger } from '@logtape/logtape';
import { TicketSchema } from '@visor/shared/chats/ticket';
import type { Ticket } from '@visor/shared/chats/ticket';
import { defaultWorktreeDirectory } from '@visor/shared/projects/projects';
import { isTaskKey } from '@visor/shared/tasks/local-tasks';
import { pathInVm } from '@visor/shared/vms/in-vm';
import { vmHolds } from '@visor/shared/vms/vm-holds';

import { vmChatsPath } from './paths';
import { readSaved, writeSaved } from './saved';
import { placedHere } from './shown-here';
import type { VmSide } from './shown-here';

const logger = getLogger(['visor', 'vm-visors']);

type Options = {
  profile: string;
  ownKeys: () => Promise<ReadonlySet<string>>;
  changed: () => void;
  served: (vm: string) => void;
};

const holding = (vms: readonly string[], path: string) =>
  vms
    .filter((vm) => vmHolds(vm, path) || vmHolds(defaultWorktreeDirectory(vm), path))
    .toSorted((a, b) => b.length - a.length)[0];

const createSavedChats = (path: string) => {
  const chats = new Map<string, Ticket>();

  const loaded = readSaved(path, TicketSchema).then((saved) => {
    for (const [key, chat] of saved) {
      if (isTaskKey(key) && chat.key === key && chat.vm) chats.set(key, chat);
      else logger.warning('Dropped a saved VM chat with an unusable key or VM: {key}', { key });
    }
  });

  let saving = Promise.resolve();

  const save = () =>
    (saving = saving
      .catch(() => undefined)
      .then(() => writeSaved(path, Object.fromEntries(chats))));

  return { chats, loaded, save };
};

export const createVmChatList = ({ profile, ownKeys, changed, served }: Options) => {
  const { chats, loaded, save } = createSavedChats(vmChatsPath(profile));
  const refused = new Set<string>();
  let own: ReadonlySet<string> = new Set();

  const refuse = (vm: string, key: string) => {
    if (refused.has(key)) return;

    refused.add(key);
    logger.warning('The VM at {vm} listed {key}, which isn’t a chat of its own.', { vm, key });
  };

  const ready = async () => {
    await loaded;
    own = await ownKeys();

    for (const [key, chat] of chats) {
      if (!own.has(key)) continue;

      chats.delete(key);
      refuse(chat.vm ?? '', key);
    }
  };

  const readyToRead = async () => {
    await loaded;

    if (chats.size) await ready();
  };

  const chatsIn = (vm: string) => [...chats.values()].filter((chat) => chat.vm === vm);

  const projectOf = (vm: string) =>
    chatsIn(vm).find(({ repository }) => repository && !holding([vm], repository))?.repository;

  const servicesIn = (vm: string) => chatsIn(vm).flatMap((chat) => chat.services ?? []);

  const vms = () => [...new Set([...chats.values()].flatMap((chat) => chat.vm ?? []))];

  const side = (vm: string, project = projectOf(vm)): VmSide => ({
    vm,
    project,
    directory: (named) => {
      const directory = resolve(pathInVm(named));

      return holding([vm, ...vms()], directory) === vm ? directory : undefined;
    },
    elsewhere: (key) => own.has(key) || (chats.get(key)?.vm ?? vm) !== vm,
  });

  const keep = async (vm: string, tickets: readonly Ticket[], project?: string) => {
    await ready();

    const here = side(vm, project);
    const next: Ticket[] = [];

    for (const ticket of tickets) {
      if (isTaskKey(ticket.key) && !here.elsewhere(ticket.key)) next.push(placedHere(ticket, here));
      else refuse(vm, ticket.key);
    }

    if (next.every((ticket) => Bun.deepEquals(ticket, chats.get(ticket.key)))) return;

    const before = servicesIn(vm);

    for (const ticket of next) chats.set(ticket.key, ticket);

    if (!Bun.deepEquals(before, servicesIn(vm))) served(vm);

    changed();
    await save();
  };

  return {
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

      if (chats.has(key)) await ready();

      return chats.get(key);
    },
    vmHolding: async (directory: string) => {
      await readyToRead();

      return holding(vms(), directory);
    },
    forget: async (keys: readonly string[]) => {
      if (!keys.length) return;

      for (const key of keys) chats.delete(key);

      changed();
      await save();
    },
  };
};

export type VmChatList = ReturnType<typeof createVmChatList>;
