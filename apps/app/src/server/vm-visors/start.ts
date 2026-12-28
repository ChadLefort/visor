import { getLogger } from '@logtape/logtape';
import type { ChatOrigin, Ticket } from '@visor/shared/chats/ticket';
import { RequestError } from '@visor/shared/responses';
import { newChatKey } from '@visor/shared/tasks/local-tasks';
import type { PlanningSource } from '@visor/shared/todos/planning';
import { NEW_VM } from '@visor/shared/vms/vm-protocol';

import type { OwnerPrincipal } from '~/server/auth/principal';
import type { StartingChat } from '~/server/chats/actions';
import type { OutsideWork } from '~/server/vm-outside/outside';
import { lastWords } from '~/server/vms/last-words';

import type { VmChatList } from './chat-list';
import type { VmFiles } from './files';
import type { Guests } from './guests';
import type { OwnerProfile } from './owner-profile';
import { requireVmModel } from './require-model';
import { createSavedStarts, startingTicket } from './saved-starts';
import type { SavedStarts, Start } from './saved-starts';
import { createFollowUps } from './start-follow-ups';
import type { FollowUps, GuestMessage } from './start-follow-ups';
import { createMessenger, createPoster, requireHeld } from './start-post';
import type { LinkPlanning, Poster } from './start-post';
import { createStartWorktrees } from './start-worktrees';
import type { StartWorktrees, WorktreeOptions } from './start-worktrees';
import type { UndeliveredMessages } from './undelivered';

const logger = getLogger(['visor', 'vm-visors']);

type RunOptions = {
  saved: SavedStarts;
  guests: Guests;
  list: VmChatList;
  worktrees: StartWorktrees;
  postTo: Poster['post'];
  deliver: FollowUps['deliver'];
  tidy: () => Promise<void>;
};

const createRuns = ({ saved, guests, list, worktrees, postTo, deliver, tidy }: RunOptions) => {
  const { starts, loaded, put } = saved;
  const running = new Map<string, Promise<void>>();

  const vmFor = async ({ key, chat, vm }: Start) => {
    if (vm) return vm;

    const claim = (path: string) => {
      const start = starts.get(key);

      if (start) starts.set(key, { ...start, vm: path });
    };

    const path = await worktrees.add(chat.folder ?? '', chat, claim);
    const start = starts.get(key);

    if (start) await put(start);

    return path;
  };

  const attempt = async (key: string) => {
    const start = starts.get(key);

    if (!start) return;

    const made = (await list.get(key))?.vm;
    const vm = made ?? (await vmFor(start));

    if (!starts.has(key)) return;

    if (!made) {
      await guests.to(vm, { wakes: true, makes: !start.chat.sideOf });

      if (!starts.has(key)) return;

      await postTo(vm, start);
    }

    await deliver(key, vm);
  };

  const failed = async (key: string, error: unknown) => {
    if (!starts.has(key) || guests.signal.aborted) return;

    const made = await list.get(key);
    const start = starts.get(key);

    if (!start || guests.signal.aborted) return;

    logger.warning('Couldn’t start {key} in its VM: {error}', { key, error });

    const said = lastWords(error instanceof Error ? error.message : String(error));

    const unanswered = made
      ? 'The chat’s VM didn’t answer. Send a message to try again.'
      : `The chat couldn’t start in its VM: ${said} Try again.`;

    await put({ ...start, error: error instanceof RequestError ? error.message : unanswered });
  };

  const run = async (key: string) => {
    try {
      await attempt(key).catch((error: unknown) => failed(key, error));
    } finally {
      running.delete(key);
    }

    if (!guests.signal.aborted) await tidy();
  };

  const go = (key: string) => {
    if (running.has(key)) return;

    const ran = run(key).catch((error: unknown) => {
      logger.error('Couldn’t save how {key} went in its VM: {error}', { key, error });
    });

    running.set(key, ran);
  };

  return {
    running,
    go,
    finished: async (key: string) => {
      await loaded;

      const waiting = starts.get(key);

      if (waiting && !waiting.error) go(key);

      await running.get(key);

      const left = starts.get(key);

      if (left) {
        throw new RequestError(
          'unavailable',
          left.error ?? 'Visor quit while this started. Its chat starts once Visor is back.',
        );
      }
    },
  };
};

type FollowOptions = Pick<RunOptions, 'saved' | 'list'> &
  Pick<FollowUps, 'keep'> &
  Pick<ReturnType<typeof createRuns>, 'running' | 'go'>;

const followWith =
  ({ saved, list, keep, running, go }: FollowOptions) =>
  async (message: GuestMessage) => {
    await saved.loaded;

    const { key } = message;
    const made = await list.get(key);
    const error = saved.starts.get(key)?.error;

    if (error && !made) throw new RequestError('unavailable', error);

    if (!(await keep(message))) return false;

    if (error) {
      await running.get(key);
      go(key);
    }

    return true;
  };

type CarryOnOptions = Pick<RunOptions, 'saved' | 'list' | 'tidy'> & Pick<FollowOptions, 'go'>;

const carryOnWith =
  ({ saved: { starts, loaded }, list, go, tidy }: CarryOnOptions) =>
  async () => {
    await loaded;

    for (const { key, origin, linkedFrom } of starts.values()) {
      list.expect(key, { origin, linkedFrom });
    }

    for (const { key, error } of starts.values()) {
      if (!error || (await list.get(key))) go(key);
    }

    await tidy();
  };

const sendKeptWith =
  ({ saved: { starts }, list, running, go }: Omit<FollowOptions, 'keep'>) =>
  async (vm: string) => {
    for (const { key, error } of starts.values()) {
      if (!error || (await list.get(key))?.vm !== vm) continue;

      await running.get(key);
      go(key);
    }
  };

export type VmChatInput = StartingChat & { vm: string };

type StartContext = { owner?: OwnerPrincipal; origin?: ChatOrigin; key?: string } & Pick<
  Start,
  'run' | 'limits' | 'linkedFrom'
>;

type Options = WorktreeOptions & {
  profile: string;
  guests: Guests;
  list: VmChatList;
  files: VmFiles;
  undelivered: UndeliveredMessages;
  outside: Pick<OutsideWork, 'heard'>;
  ownerProfile: OwnerProfile;
  linkPlanning: LinkPlanning;
  planningText: (source: PlanningSource, owner: OwnerPrincipal) => Promise<string>;
  changed: () => void;
};

const startOf = async (
  { asides = [], said, ...chat }: VmChatInput,
  { key = newChatKey(), ...context }: StartContext,
  planningText: Options['planningText'],
) => {
  const { owner } = context;
  const { vm, planningSource } = chat;
  const planning = planningSource && owner ? [await planningText(planningSource, owner)] : [];

  return {
    ...context,
    key,
    chat,
    asides: [...asides, ...planning],
    ...(typeof said === 'object' ? { said } : said ? { fromOwner: true as const } : {}),
    vm: vm === NEW_VM ? undefined : vm,
    startedAt: new Date().toISOString(),
  };
};

export const createVmChatStarts = (options: Options) => {
  const { guests, list } = options;
  const saved = createSavedStarts(options);
  const { starts, loaded, put, forget } = saved;
  const worktrees = createStartWorktrees(options);
  const { post: postTo, posting } = createPoster(options);

  const startingIn = (vm: string, except?: string) =>
    [...starts.values(), ...[...posting].map(([key, { vm }]) => ({ key, vm }))].some(
      (start) => start.vm === vm && start.key !== except,
    );

  const tidy = () =>
    worktrees.clearUnused(async (vm) => startingIn(vm) || (await list.chatsIn(vm)).length > 0);

  const followUps = createFollowUps({
    saved,
    undelivered: options.undelivered,
    reach: (vm) => guests.to(vm, { wakes: true }),
    send: createMessenger(options),
  });

  const { running, go, finished } = createRuns({
    ...options,
    saved,
    worktrees,
    postTo,
    deliver: followUps.deliver,
    tidy,
  });

  let resumed: Promise<void> = Promise.resolve();

  const carryOn = carryOnWith({ saved, list, go, tidy });

  const ticketOf = (start: Start) =>
    startingTicket(start, start.vm ? guests.stateOf(start.vm) : 'making');

  return {
    startingIn,
    start: async (input: VmChatInput, context: StartContext = {}): Promise<Ticket> => {
      requireHeld(input.vm, input, list);
      requireVmModel(input.agent);

      const start: Start = await startOf(input, context, options.planningText);

      if (!start.run && !start.linkedFrom && start.vm && guests.ready(start.vm)) {
        return postTo(start.vm, start);
      }

      await loaded;

      const made = start.linkedFrom && (await list.get(start.key));
      const pending = start.linkedFrom && starts.get(start.key);

      if (made) return made;

      if (pending && !pending.error) return ticketOf(pending);

      await put({ ...start, ...(pending ? { followUps: pending.followUps } : {}) });
      go(start.key);

      return ticketOf(start);
    },
    get: async (key: string) => {
      await loaded;

      return starts.get(key);
    },
    all: async () => {
      await loaded;

      return [...starts.values()].map(ticketOf);
    },
    again: async (key: string) => {
      const start = starts.get(key);

      if (!start?.error) return;

      await put({ ...start, error: undefined });
      go(key);
    },
    follow: followWith({ saved, list, keep: followUps.keep, running, go }),
    sendKept: sendKeptWith({ saved, list, running, go }),
    finished,
    settled: async (key: string) => {
      await posting.get(key)?.done.catch(() => undefined);
    },
    drop: async (key: string) => {
      await forget(key);

      if (!running.has(key)) await tidy();
    },
    close: async () => {
      await resumed.catch(() => undefined);
      await Promise.all(running.values());
      await worktrees.cleared();
    },
    resume: () => (resumed = carryOn()),
  };
};

export type VmChatStarts = ReturnType<typeof createVmChatStarts>;
