import type { Ticket } from '@visor/shared/chats/ticket';
import { RequestError } from '@visor/shared/responses';
import type * as z from 'zod/mini';

import type { ChatTurn } from '~/server/chats/turn';

import type { VmChatList } from './chat-list';
import { GUEST_MESSAGES_PATH } from './guest-route';
import type { GuestMessageSchema } from './guest-route';
import type { Guests } from './guests';
import type { ListedVms } from './listed-vms';
import { requireVmModel } from './require-model';
import type { Start } from './saved-starts';
import type { VmChatStarts } from './start';
import { post } from './start-post';
import { createMovingWait } from './turns';
import type { createNews, createVmTurns } from './turns';

type Options = {
  list: VmChatList;
  guests: Guests;
  starts: Pick<VmChatStarts, 'get' | 'all'>;
  listed: ListedVms;
  news: ReturnType<typeof createNews>;
  readAwake: ReturnType<typeof createVmTurns>['readAwake'];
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

const stoppedTurn = ({ status, question, failure }: Ticket, mark: string): ChatTurn => ({
  status,
  messages: [],
  mark: `${mark}:stopped`,
  note:
    status === 'running'
      ? 'Its VM is stopped, so it goes on once the VM starts again.'
      : 'Its VM is stopped, so its answer comes once the VM starts again.',
  ...(question ? { waits: question } : {}),
  ...(failure ? { failed: true } : {}),
});

export const createVmLinkedChats = ({ list, guests, starts, listed, news, readAwake }: Options) => {
  const isStopped = (vm: string) => guests.stateOf(vm) === 'stopped';

  const moving = async (key: string) => {
    const chat = await list.get(key);

    if (chat?.vm) return chat.status === 'running' && !isStopped(chat.vm);

    const start = await starts.get(key);

    return start !== undefined && !start.error;
  };

  return {
    vms: listed,
    tickets: async (keys: readonly string[]) => {
      const asked = [...(await list.all()), ...(await starts.all())].filter(({ key }) =>
        keys.includes(key),
      );

      const there = await Promise.all(
        asked.map(async ({ vm }) => vm === undefined || listed.holds(vm)),
      );

      return asked.filter((_, index) => there[index]);
    },
    projectOf: async (vm: string) => {
      await list.chatsIn(vm);

      return list.projectOf(vm);
    },
    waitForIdle: createMovingWait(news, moving),
    readTurn: async (key: string, known?: string): Promise<ChatTurn> => {
      const chat = await list.get(key);

      if (!chat?.vm) return startingTurn(await starts.get(key));

      const { vm, status, updatedAt } = chat;
      const mark = `${status}:${updatedAt}`;

      if (!(await listed.holds(vm))) throw gone();

      if (isStopped(vm)) {
        return known === mark ? { status, messages: [], mark } : stoppedTurn(chat, mark);
      }

      if (status === 'running') return { status, messages: [] };

      if (known === mark) return { status, messages: [], mark };

      try {
        await guests.to(vm);
      } catch (error) {
        if (error instanceof RequestError && error.code === 'vm-stopped') {
          return stoppedTurn(chat, mark);
        }

        throw error;
      }

      return { ...(await readAwake(key)), mark };
    },
    send: async (message: z.infer<typeof GuestMessageSchema>) => {
      requireVmModel(message.model);

      const vm = (await list.get(message.key))?.vm;

      if (!vm) {
        const start = await starts.get(message.key);

        throw start
          ? new RequestError('unavailable', start.error ?? 'This chat starts once its VM is ready.')
          : gone();
      }

      await post(await guests.to(vm, { wakes: true }), GUEST_MESSAGES_PATH, message);
    },
  };
};
