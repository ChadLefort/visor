import type { Context } from '@earendil-works/chord/context';
import { CompactionTask, defineExtension, hook } from '@earendil-works/pi-durable';
import type { Conversation, ConversationId, Harness } from '@earendil-works/pi-durable';
import { RequestError } from '@visor/shared/responses';

export const createManualCompactions = (harness: () => Harness) => {
  const listeners = new Set<(conversation: ConversationId) => void>();

  const extension = defineExtension({
    name: 'durable.manual-compactions',
    hooks: [
      hook(CompactionTask, {
        beforeCompact: ({ reason }, { conversationId }) => {
          if (reason === 'manual') for (const heard of listeners) heard(conversationId);

          return undefined;
        },
      }),
    ],
  });

  const compact = async (
    conversation: Conversation,
    instructions: string | undefined,
    context: Context,
  ) => {
    const begun = Promise.withResolvers<undefined>();

    const heard = (id: ConversationId) => {
      if (id === conversation.id) begun.resolve(undefined);
    };

    listeners.add(heard);

    try {
      const task = await conversation.compact(instructions, context);
      const ended = await Promise.race([begun.promise, harness().waitForTask(task, context)]);

      if (!ended) return;

      const { outcome } = ended.state;

      if (outcome.status === 'failed') throw new RequestError('unavailable', outcome.error.message);

      if (outcome.status === 'completed' && !outcome.result.submissionId) {
        throw new RequestError('invalid-request', "There's nothing to compact yet.");
      }
    } finally {
      listeners.delete(heard);
    }
  };

  return { extension, compact };
};

export type ManualCompactions = ReturnType<typeof createManualCompactions>;
