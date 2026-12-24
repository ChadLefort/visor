import { randomBytes } from 'node:crypto';
import { realpath } from 'node:fs/promises';
import { dirname, isAbsolute, resolve } from 'node:path';

import type { Ticket } from '@visor/shared/chats/ticket';
import { PANE_LIMITS } from '@visor/shared/panes/window-panes';
import { contains } from '@visor/shared/profile/paths.node';
import { isTaskKey } from '@visor/shared/tasks/local-tasks';
import { PANE_SHELL_LIMIT, PANE_TERMINAL } from '@visor/shared/terminal/terminals';
import type { PaneShell, PaneShellPlace, StartPaneShell } from '@visor/shared/terminal/terminals';
import { isInVm, pathInVm } from '@visor/shared/vms/in-vm';
import type { Vm } from '@visor/shared/vms/vm-protocol';

import type { KnownDirectory } from '~/server/code/directories';
import { directoryOrHome, homeDirectory } from '~/server/runtime/home';
import { vmSshCommand } from '~/server/vms/ssh';

import type { Terminals } from './sessions';

// oxlint-disable-next-line visor/comments -- the Mac names, opens and watches a pane shell in three separate requests
// A pane names its shell, opens it and watches it in three requests, so one that is not opened yet
// has been given up only once it has stayed that way longer than those take.
const UNOPENED_MS = 10_000;

const IDLE_MS = 60 * 60 * 1000;
const SWEEP_EVERY_MS = 5 * 60 * 1000;

type PaneShellTerminals = Pick<Terminals, 'close' | 'shells' | 'folder' | 'foreground' | 'working'>;

type WaitingShell = { folder: string; since: number; command?: string };

type ShellOwner = { host: string; agent: boolean };

export type VmChatPlaces = {
  holds: (key: string) => Promise<boolean>;
  vmHolding: (directory: string) => Promise<string | undefined>;
  chatInVm: (key: string) => Promise<Pick<Ticket, 'vm' | 'workspace'> | undefined>;
};

type PaneShellOptions = {
  terminals: PaneShellTerminals;
  workingDirectory: (conversation: string) => Promise<string>;
  known: KnownDirectory;
  listVms?: () => Promise<Vm[]>;
  vmChats?: VmChatPlaces;
  home?: () => string;
  limit?: number;
  agentLimit?: number;
  now?: () => number;
};

type FolderLookup = {
  terminals: PaneShellTerminals;
  workingDirectory: (conversation: string) => Promise<string>;
  known: KnownDirectory;
  listVms?: () => Promise<Vm[]>;
  vmChats?: VmChatPlaces;
  home: () => string;
};

const knownAncestor = async (
  known: KnownDirectory,
  folder: string,
): Promise<string | undefined> => {
  if (await known(folder)) return folder;

  const parent = dirname(folder);

  return parent !== folder ? knownAncestor(known, parent) : undefined;
};

const insideKnown = async (folder: string, ancestor: string) => {
  const [realFolder, realAncestor] = await Promise.all([
    realpath(folder).catch(() => undefined),
    realpath(ancestor).catch(() => undefined),
  ]);

  return Boolean(realFolder && realAncestor && contains(realAncestor, realFolder));
};

const knownFolder = async (known: KnownDirectory, home: () => string, path: string) => {
  if (!isAbsolute(path)) return home();

  const folder = resolve(path);

  if (folder === home()) return directoryOrHome(folder, home());

  const ancestor = await knownAncestor(known, folder);

  return ancestor && (await insideKnown(folder, ancestor))
    ? directoryOrHome(folder, home())
    : home();
};

const folderForPlace = async (
  place: Exclude<PaneShellPlace, { kind: 'vm' }>,
  { terminals, workingDirectory, known, home }: FolderLookup,
) => {
  switch (place.kind) {
    case 'home':
      return home();
    case 'folder':
      return knownFolder(known, home, place.path);
    case 'conversation':
      return isTaskKey(place.key) ? workingDirectory(place.key).catch(home) : home();
    default:
      return directoryOrHome(
        (await terminals.foreground(place.from))?.cwd ?? terminals.folder(place.from),
        home(),
      );
  }
};

type PaneShellState = FolderLookup & {
  waiting: Map<string, WaitingShell>;
  owners: Map<string, ShellOwner>;
  limit: number;
  agentLimit: number;
  now: () => number;
};

const forgetShell = (state: PaneShellState, id: string) => {
  state.waiting.delete(id);
  state.owners.delete(id);
};

const openPaneShells = ({ terminals, waiting, owners }: PaneShellState) => {
  const shells = terminals.shells().filter(({ id }) => PANE_TERMINAL.test(id));
  const ids = new Set(shells.map(({ id }) => id));

  for (const id of ids) waiting.delete(id);

  for (const id of owners.keys()) {
    if (!ids.has(id) && !waiting.has(id)) owners.delete(id);
  }

  return shells;
};

const capacityRefusal = (state: PaneShellState, openCount: number, agent: boolean) => {
  const agents = [...state.owners.values()].filter((owner) => owner.agent).length;

  if (agent && agents >= state.agentLimit) {
    return `An agent can have ${state.agentLimit} terminals open. Close one first.`;
  }

  if (openCount + state.waiting.size < state.limit) return undefined;

  const givenUp = state.now() - UNOPENED_MS;
  const [unopened] = [...state.waiting].find(([, { since }]) => since <= givenUp) ?? [];

  if (!unopened) return `${state.limit} terminals is the most. Close one first.`;

  forgetShell(state, unopened);

  return undefined;
};

const listHostShells = (state: PaneShellState, host: string): Promise<PaneShell[]> =>
  Promise.all(
    openPaneShells(state)
      .filter(({ id }) => state.owners.get(id)?.host === host)
      .map(async ({ id, watched, busy }) => {
        const front = await state.terminals.foreground(id);

        return {
          id,
          folder: front?.cwd ?? state.terminals.folder(id) ?? state.home(),
          program: front?.program ?? '',
          busy: front?.busy ?? busy,
          attached: watched,
        };
      }),
  );

const sweepIdleShells = async (state: PaneShellState) => {
  const idle = state.now() - IDLE_MS;

  for (const [id, { since }] of state.waiting) {
    if (since <= idle) forgetShell(state, id);
  }

  const unwatched = () =>
    openPaneShells(state)
      .filter(({ watched, unwatchedSince }) => !watched && unwatchedSince <= idle)
      .map(({ id }) => id);

  const working = new Set<string>();

  await Promise.all(
    unwatched().map(async (id) => {
      if (await state.terminals.working(id)) working.add(id);
    }),
  );

  for (const id of unwatched()) {
    if (!working.has(id)) state.terminals.close(id);
  }
};

type PlaceInVm = { vm?: string; directory?: string; missing: string };

const placeInVm = async (
  place: Exclude<PaneShellPlace, { kind: 'vm' }>,
  { vmChats }: FolderLookup,
): Promise<PlaceInVm | undefined> => {
  if (place.kind === 'folder' && isInVm(place.path)) {
    const directory = resolve(pathInVm(place.path));

    return {
      vm: await vmChats?.vmHolding(directory),
      directory,
      missing: `No VM has ${directory}.`,
    };
  }

  if (place.kind !== 'conversation' || !(await vmChats?.holds(place.key))) return undefined;

  const chat = await vmChats?.chatInVm(place.key);

  return {
    vm: chat?.vm,
    directory: chat?.workspace && pathInVm(chat.workspace),
    missing: 'The VM of this chat isn’t ready yet.',
  };
};

type Opening = { folder: string; command?: string } | { error: string; status: 404 };

const openingInVm = async (
  { vm: folder, directory, missing }: PlaceInVm,
  { listVms, home }: FolderLookup,
): Promise<Opening> => {
  const vm = folder && (await listVms?.())?.find((entry) => entry.folder === folder);

  if (!vm) return { error: missing, status: 404 };

  return {
    folder: await directoryOrHome(vm.folder, home()),
    command: vmSshCommand(vm.name, directory),
  };
};

const openingAt = async (place: PaneShellPlace, state: PaneShellState): Promise<Opening> => {
  if (place.kind === 'vm') {
    return openingInVm({ vm: place.folder, missing: `No VM belongs to ${place.folder}.` }, state);
  }

  const inside = await placeInVm(place, state);

  return inside ? openingInVm(inside, state) : { folder: await folderForPlace(place, state) };
};

export const createPaneShells = ({
  terminals,
  workingDirectory,
  known,
  listVms,
  vmChats,
  home = homeDirectory,
  limit = PANE_SHELL_LIMIT,
  agentLimit = PANE_LIMITS.agentShells,
  now = Date.now,
}: PaneShellOptions) => {
  const state: PaneShellState = {
    terminals,
    workingDirectory,
    known,
    listVms,
    vmChats,
    home,
    waiting: new Map(),
    owners: new Map(),
    limit,
    agentLimit,
    now,
  };

  let timer: ReturnType<typeof setInterval> | undefined;

  const sweep = async () => {
    await sweepIdleShells(state);

    if (openPaneShells(state).length + state.waiting.size === 0) {
      clearInterval(timer);
      timer = undefined;
    }
  };

  return {
    start: async ({ place, host, agent = false }: StartPaneShell) => {
      const opening = await openingAt(place, state);

      if ('error' in opening) return opening;

      const error = capacityRefusal(state, openPaneShells(state).length, agent);

      if (error) return { error };

      const id = `pane-${randomBytes(8).toString('hex')}`;

      state.waiting.set(id, { ...opening, since: now() });
      state.owners.set(id, { host, agent });
      timer ??= setInterval(() => void sweep(), SWEEP_EVERY_MS).unref();

      return { id, folder: opening.folder };
    },
    list: (host: string): Promise<PaneShell[]> => listHostShells(state, host),
    sweep,
    forget: (id: string) => forgetShell(state, id),
    folder: (id: string) => terminals.folder(id) ?? state.waiting.get(id)?.folder,
    consumeCommand: (id: string) => {
      const waiting = state.waiting.get(id);

      if (!waiting?.command) return undefined;

      const { command } = waiting;

      delete waiting.command;

      return command;
    },
  };
};
