import type { ConversationId } from '@earendil-works/pi-durable';
import { getLogger } from '@logtape/logtape';

const logger = getLogger(['visor', 'workflow', 'services']);

/**
 * Conversations' worktree services starting again in the background, after Visor came back
 * without them: one start at a time for each conversation, and why the last one failed, which the
 * agent hears with the next message.
 */
export const createServiceStarts = (start: (id: ConversationId) => Promise<unknown>) => {
  const running = new Map<ConversationId, Promise<void>>();
  const failed = new Map<ConversationId, string>();

  return {
    start: (id: ConversationId) => {
      if (running.has(id)) return;

      failed.delete(id);

      const started = start(id)
        .then(
          () => undefined,
          (error: unknown) => {
            logger.warning('Workspace services could not resume.');
            failed.set(
              id,
              error instanceof Error && error.message ? error.message : 'They failed.',
            );
          },
        )
        .finally(() => running.delete(id));

      running.set(id, started);
    },
    underway: (id: ConversationId) => running.get(id),
    takeFailure: (id: ConversationId) => {
      const reason = failed.get(id);

      failed.delete(id);

      return reason;
    },
  };
};

export type ServiceStarts = ReturnType<typeof createServiceStarts>;
