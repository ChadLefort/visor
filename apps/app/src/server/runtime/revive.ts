import type { Harness, TaskId, Tx } from '@earendil-works/pi-durable';
import { getLogger } from '@logtape/logtape';

const logger = getLogger(['visor', 'runtime', 'revive']);

const cutOff = (task: Awaited<ReturnType<Tx['task']>>) => {
  if (task?.state.status !== 'terminal' || task.state.outcome.status !== 'faulted') return false;

  const { detail } = task.state.outcome.error;

  return typeof detail === 'object' && detail !== null && 'reason' in detail
    ? detail.reason === 'restart_limit'
    : false;
};

/**
 * Pi Durable ends a task cut off too many times in a row, like by crashes during a run. A restart
 * starts a scheduled one again, since nothing else would notice it stopped.
 */
export const reviveCutOff = async (
  tx: Tx,
  task: TaskId | undefined,
  start: () => Promise<unknown>,
) => {
  if (task && cutOff(await tx.task(task))) await start();
};

/**
 * Revives now, for tasks a previous run already ended, and again each time Pi Durable ends one,
 * which for a task cut off in the run before happens only once `resume()` reaches it.
 */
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
