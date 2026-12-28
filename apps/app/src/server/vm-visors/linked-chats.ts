import type { Ticket } from '@visor/shared/chats/ticket';
import { RequestError } from '@visor/shared/responses';

import type { ChatTurn } from '~/server/chats/turn';
import type { News } from '~/server/runtime/news';

import type { VmChatList } from './chat-list';
import type { VmFiles } from './files';
import type { Guests } from './guests';
import type { ListedVms } from './listed-vms';
import type { OwnerProfile, OwnerSources } from './owner-profile';
import type { Start } from './saved-starts';
import type { VmChatStarts } from './start';
import type { GuestMessage } from './start-follow-ups';
import { createMessenger } from './start-post';
import { createMovingWait } from './turns';
import type { createVmTurns } from './turns';
import type { UndeliveredMessages } from './undelivered';
import { unsentSince } from './unsent';

type Options = {
  list: VmChatList;
  guests: Guests;
  starts: Pick<VmChatStarts, 'get' | 'all' | 'follow'>;
  files: VmFiles;
  undelivered: Pick<UndeliveredMessages, 'of'>;
  listed: ListedVms;
  news: News;
  readAwake: ReturnType<typeof createVmTurns>['readAwake'];
  requireRunnable: OwnerSources['models']['requireRunnable'];
  owner: Pick<OwnerProfile, 'beforeMessage'>;
};

const gone = () => new RequestError('not-found', 'That chat isn’t in a VM any more.');

const startingTurn = (start: Start | undefined): ChatTurn => {
  if (!start) throw gone();

  const { error, startedAt } = start;

  if (!error) return { status: 'running', messages: [] };

  return {
    status: 'waiting',
    messages: [],
    failed: true,
    mark: `unstarted:${startedAt}`,
    note: `It couldn't start. ${error}`,
  };
};

const markOf = ({ status, completion, ended, question, failure }: Ticket) =>
  Bun.hash(
    JSON.stringify([status, completion?.id, ended?.id, question, failure?.at, failure?.message]),
  ).toString(36);

const PAUSED = ':paused';

const pausedMark = (chat: Ticket, mark: string, known: string) => {
  if (chat.status !== 'running') return `${mark}:stopped`;

  return known.endsWith(PAUSED) ? known : `${known}${PAUSED}`;
};

const stoppedTurn = (chat: Ticket, mark: string, known: string) => ({
  status: chat.status,
  messages: [],
  owes: true as const,
  mark: pausedMark(chat, mark, known),
  note:
    chat.status === 'running'
      ? 'Its VM is stopped, so it goes on once the VM starts again.'
      : 'Its VM is stopped, so its answer comes once the VM starts again.',
  ...(chat.question ? { waits: chat.question } : {}),
  ...(chat.failure ? { failed: true as const } : {}),
});

export const createVmLinkedChats = ({
  list,
  guests,
  starts,
  files,
  undelivered,
  listed,
  news,
  readAwake,
  requireRunnable,
  owner,
}: Options) => {
  const deliver = createMessenger({ guests, files, ownerProfile: owner });
  const isStopped = (vm: string) => guests.stateOf(vm) === 'stopped';

  const moving = async (key: string) => {
    const start = await starts.get(key);

    if (start && !start.error) return true;

    const chat = await list.get(key);

    return (
      chat?.vm !== undefined &&
      chat.status === 'running' &&
      !isStopped(chat.vm) &&
      !(await listed.isMissing(chat.vm))
    );
  };

  return {
    vms: listed,
    tickets: async (keys: readonly string[]) => {
      const made = await list.all();

      const starting = (await starts.all()).filter(
        ({ key }) => !made.some((chat) => chat.key === key),
      );

      const asked = [...made, ...starting].filter(({ key }) => keys.includes(key));

      const missing = await Promise.all(
        asked.map(async ({ vm }) => vm !== undefined && listed.isMissing(vm)),
      );

      return asked.filter((_, index) => !missing[index]);
    },
    projectOf: async (vm: string) => {
      await list.chatsIn(vm);

      return list.projectOf(vm);
    },
    repositoriesIn: async (vm: string) => [
      ...new Set([vm, ...(await list.chatsIn(vm)).flatMap(({ repository }) => repository ?? [])]),
    ],
    waitForIdle: createMovingWait(news, moving),
    readTurn: async (key: string, known?: string): Promise<ChatTurn> => {
      const chat = await list.get(key);

      const start = await starts.get(key);

      if (!chat?.vm || (start && !start.error)) return startingTurn(start);

      const { vm, status } = chat;
      const mark = markOf(chat);
      const unsent = unsentSince(known, start, await undelivered.of(key));
      const stopped = () => unsent.tell(stoppedTurn(chat, mark, unsent.known));

      if (await listed.isGone(vm)) throw gone();

      if (await listed.isMissing(vm)) {
        throw new RequestError('unavailable', 'devvm doesn’t list this chat’s VM right now.');
      }

      if (unsent.isKnown(mark)) return { status, messages: [], ...(known ? { mark: known } : {}) };

      if (isStopped(vm)) return stopped();

      if (status === 'running') return { status, messages: [] };

      try {
        await guests.to(vm);
      } catch (error) {
        if (error instanceof RequestError && error.code === 'vm-stopped') {
          return stopped();
        }

        throw error;
      }

      return unsent.tell({ ...(await readAwake(key)), mark });
    },
    send: async (message: GuestMessage) => {
      await requireRunnable(message.model);

      if (await starts.follow(message)) return;

      const vm = (await list.get(message.key))?.vm;

      if (!vm) throw gone();

      await deliver(vm, message);
    },
  };
};
