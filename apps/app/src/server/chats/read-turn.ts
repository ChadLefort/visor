import { BACKGROUND_CONTEXT, withAbortSignal, withCancel } from '@earendil-works/chord/context';
import type { Context } from '@earendil-works/chord/context';
import type { Harness } from '@earendil-works/pi-durable';
import { RequestError } from '@visor/shared/responses';

import { readOwnerWait, readTicketState } from '~/server/conversations/tickets';
import { councilTasks } from '~/server/council/coordinator';
import { readTranscript } from '~/server/runtime/snapshot/snapshot';
import type { Engine } from '~/server/workflow/engine';
import { backgroundAgentTasks } from '~/server/workflow/subagents/documents';

import type { ChatTurn } from './turn';

const context = BACKGROUND_CONTEXT;

type ChatAccess = { engine: () => Pick<Engine, 'conversationFor'>; harness: () => Harness };

export const createChatTurnReader =
  (late: ChatAccess) =>
  async (chat: string): Promise<ChatTurn> => {
    const conversation = await late.engine().conversationFor(chat);

    return late.harness().commit(async (tx) => {
      const { status, failure, heard = [], asks = [] } = await readTicketState(tx, conversation.id);
      const waits = await readOwnerWait(tx, conversation.id);

      return {
        status,
        heard,
        asks,
        messages: (await readTranscript(tx, conversation.id)).messages.filter(
          (message) => !message.shell,
        ),
        ...(failure ? { failed: true as const, failure: failure.message } : {}),
        ...(waits ? { waits } : {}),
      };
    }, context);
  };

export type ChatTurnReader = ReturnType<typeof createChatTurnReader>;

export const turnOrGone = (read: Promise<ChatTurn>): Promise<ChatTurn | 'gone' | undefined> =>
  read.catch((error: unknown) =>
    error instanceof RequestError && error.code === 'not-found' ? 'gone' : undefined,
  );

// oxlint-disable-next-line visor/comments
/**
 * Waits up to `ms` for the chat to have nothing running, without a commit meanwhile as a task's
 * sleep would make, which wakes every open conversation stream. True once it's idle or can't be
 * found, so the caller reads it again; false when the time ran out.
 */
export const idleChatWait =
  (late: ChatAccess): IdleChatWait =>
  async (chat, ms, context) => {
    const timeout = AbortSignal.timeout(ms);
    const waiting = withAbortSignal(timeout, context);

    try {
      const conversation = await late.engine().conversationFor(chat);

      // oxlint-disable-next-line visor/comments
      // Pi Durable's idle doesn't wait for background tasks.
      for (;;) {
        await conversation.waitForIdle(waiting);

        const tasks = await late.harness().commit(async (tx) => {
          const { status } = await readTicketState(tx, conversation.id);

          if (status !== 'running') return [];

          return [
            ...(await backgroundAgentTasks(tx, conversation.id)),
            ...(await councilTasks(tx, conversation.id)),
          ];
        }, waiting);

        if (!tasks.length) return true;

        const first = withCancel(waiting);

        try {
          await Promise.race(tasks.map((id) => late.harness().waitForTask(id, first.context)));
        } finally {
          first.cancel();
        }
      }
    } catch (error) {
      if (context.abortSignal?.aborted) throw error;

      return !timeout.aborted;
    }
  };

export type IdleChatWait = (chat: string, ms: number, context: Context) => Promise<boolean>;
