import type { Harness, TaskId, Tx } from '@earendil-works/pi-durable';
import { getLogger } from '@logtape/logtape';
import * as z from 'zod/mini';

const logger = getLogger(['visor', 'runtime', 'revive']);

const RestartLimitSchema = z.object({ reason: z.literal('restart_limit') });

const cutOff = (task: Awaited<ReturnType<Tx['task']>>) => {
  if (task?.state.status !== 'terminal' || task.state.outcome.status !== 'faulted') return false;

  return RestartLimitSchema.safeParse(task.state.outcome.error.detail).success;
};

// oxlint-disable-next-line visor/comments
// Pi Durable ends a task cut off too many times in a row, and nothing else would restart it.
export const reviveCutOff = async (
  tx: Tx,
  task: TaskId | undefined,
  start: () => Promise<unknown>,
) => {
  if (task && cutOff(await tx.task(task))) await start();
};

export const reviveCutOffTasks = async (harness: Harness, revive: () => Promise<void>) => {
  await revive();

  harness.observeCommits({
    advance: ({ changes }) => {
      if (!changes.some((change) => change.type === 'task' && cutOff(change.value))) return;

      // Observers can't call the Harness themselves, so the revive starts after this one returns.
      queueMicrotask(() => {
        revive().catch((error: unknown) => {
          logger.warning('A cut-off task could not be started again: {error}', { error });
        });
      });
    },
    end: () => {},
  });
};
