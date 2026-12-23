import { withAbortSignal } from '@earendil-works/chord/context';
import { CouncilSchema } from '@visor/shared/agents/council';
import { apiPath } from '@visor/shared/api/api-paths';
import { isArchived } from '@visor/shared/chats/archive';
import { TicketSchema } from '@visor/shared/chats/ticket';
import { MessageSchema } from '@visor/shared/chats/transcript';
import type { ImageAttachment } from '@visor/shared/images/attachments';
import { SplitSchema } from '@visor/shared/workflow/orchestration';
import * as z from 'zod/mini';

import type { IdleChatWait } from '~/server/chats/read-turn';
import type { ChatTurn } from '~/server/chats/turn';
import { ownerWaitWords } from '~/server/conversations/owner-wait';

import { answerOf } from './answers';
import type { VmChatList } from './chat-list';
import type { Guests } from './guests';
import type { VmChatStarts } from './start';

const SnapshotSchema = z.object({
  ticket: TicketSchema,
  messages: z.array(MessageSchema),
  split: z.optional(SplitSchema),
  council: z.optional(CouncilSchema),
});

export const createNews = () => {
  let next = Promise.withResolvers<void>();

  return {
    next: () => next.promise,
    tell: () => {
      next.resolve();
      next = Promise.withResolvers();
    },
  };
};

type Options = {
  list: VmChatList;
  guests: Guests;
  starts: Pick<VmChatStarts, 'get'>;
  news: ReturnType<typeof createNews>;
  forward: (request: Request, key: string) => Promise<Response>;
};

export const createMovingWait =
  (news: ReturnType<typeof createNews>, moving: (key: string) => Promise<boolean>): IdleChatWait =>
  async (key, ms, context) => {
    const timeout = AbortSignal.timeout(ms);
    const { abortSignal } = withAbortSignal(timeout, context);
    const stopped = Promise.withResolvers<void>();

    abortSignal?.addEventListener('abort', () => stopped.resolve(), { once: true });

    for (;;) {
      const next = news.next();

      if (!(await moving(key))) return true;

      await Promise.race([next, stopped.promise]);
      context.abortSignal?.throwIfAborted();

      if (timeout.aborted) return false;
    }
  };

export const createVmTurns = ({ list, guests, starts, news, forward }: Options) => {
  const ask = async (key: string, path: string, init?: RequestInit) =>
    answerOf(await forward(new Request(`http://visor${path}`, init), key));

  const running = async (key: string) => (await list.get(key))?.status === 'running';

  const readAwake = async (key: string): Promise<ChatTurn> => {
    const { ticket, messages, split, council } = z.parse(
      SnapshotSchema,
      await ask(key, apiPath('chat', { key })),
    );

    const waits = ownerWaitWords({
      status: ticket.status,
      splitParts: split?.proposal?.lines.length,
      proposedCouncil: council?.proposal?.council,
      undecidedCouncil: council?.runs.findLast(
        ({ phase, decision }) => phase === 'decide' && decision?.state !== 'running',
      )?.council,
    });

    return {
      status: ticket.status,
      heard: ticket.heard ?? [],
      asks: ticket.asks ?? [],
      messages: messages.filter((message) => !message.shell),
      ...(ticket.failure ? { failed: true as const } : {}),
      ...(waits ? { waits } : {}),
    };
  };

  const readTurn = async (key: string) => {
    const vm = (await list.get(key))?.vm;

    if (vm) await guests.to(vm, { wakes: true });

    return readAwake(key);
  };

  return {
    readTurn,
    readAwake,
    finishedTurn: async (key: string): Promise<ChatTurn> =>
      (await running(key)) ? { status: 'running', messages: [] } : readTurn(key),
    waitForIdle: createMovingWait(news, running),
    message: (key: string, content: string, requestId: string, images: ImageAttachment[]) =>
      ask(key, apiPath('sendMessage', { key }), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content, requestId, images }),
      }),
    stateOf: async (key: string) => {
      const chat = await list.get(key);

      if (chat) return isArchived(chat) ? ('archived' as const) : ('open' as const);

      return (await starts.get(key)) ? ('open' as const) : undefined;
    },
  };
};
