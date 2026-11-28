import { BACKGROUND_CONTEXT, type Context, withAbortSignal } from '@earendil-works/chord/context';
import type { Harness } from '@earendil-works/pi-durable';

import { readTicketState } from '~/server/conversations/tickets';
import { readTranscript } from '~/server/runtime/snapshot/snapshot';
import type { Engine } from '~/server/workflow/engine';

const context = BACKGROUND_CONTEXT;

// What a Discord reply waits on: whether the chat is still working, and its latest messages. The
// owner's shell commands are neither the agent's turns nor the owner answering it.
export const createChatTurnReader =
  (late: { engine: () => Engine; harness: () => Harness }) => async (chat: string) => {
    const conversation = await late.engine().conversationFor(chat);

    return late.harness().commit(async (tx) => {
      const { status, failure } = await readTicketState(tx, conversation.id);

      return {
        status,
        messages: (await readTranscript(tx, conversation.id)).messages.filter(
          (message) => !message.shell,
        ),
        ...(failure ? { failed: true as const } : {}),
      };
    }, context);
  };

export type ChatTurnReader = ReturnType<typeof createChatTurnReader>;

/**
 * Waits up to `ms` for the chat to have nothing running, without a commit meanwhile as a task's
 * sleep would make, which wakes every open conversation stream. True once it's idle or can't be
 * found, so the caller reads it again; false when the time ran out.
 */
export const waitForIdleChat = async (
  engine: Engine,
  chat: string,
  ms: number,
  context: Context,
) => {
  const timeout = AbortSignal.timeout(ms);

  try {
    const conversation = await engine.conversationFor(chat);

    await conversation.waitForIdle(withAbortSignal(timeout, context));

    return true;
  } catch (error) {
    if (context.abortSignal?.aborted) throw error;

    return !timeout.aborted;
  }
};

export type IdleChatWait = (chat: string, ms: number, context: Context) => Promise<boolean>;

/** `waitForIdleChat` on the engine once it's open. */
export const idleChatWait =
  (engine: () => Engine): IdleChatWait =>
  (...wait) =>
    waitForIdleChat(engine(), ...wait);
