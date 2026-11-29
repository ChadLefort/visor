import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { DEFAULT_RESTART_LIMIT } from '@earendil-works/pi-durable';
import type { Storage, StorageWrite, TaskId } from '@earendil-works/pi-durable';
import { openNodeSqliteStorage } from '@earendil-works/pi-durable/storage/sqlite/node';
import { commitWrites } from '@earendil-works/pi-durable/testing';

type Stored = Omit<NonNullable<Awaited<ReturnType<Storage['task']>>>, 'memos'>;

const rewriteTask = async (
  database: string,
  task: TaskId | undefined,
  write: (record: Stored) => StorageWrite,
) => {
  const storage = await openNodeSqliteStorage(database);
  const record = task && (await storage.task(task, BACKGROUND_CONTEXT));

  if (!record) throw new Error('There is no task to rewrite.');

  const { memos: _memos, ...stored } = record;

  await commitWrites(storage, [write(stored)], BACKGROUND_CONTEXT);
  await storage.close(BACKGROUND_CONTEXT);
};

export const cutOffTask = (database: string, task: TaskId | undefined) =>
  rewriteTask(database, task, (record) => ({
    type: 'task',
    value: {
      ...record,
      state: {
        status: 'terminal',
        outcome: {
          status: 'faulted',
          error: { message: 'Cut off', detail: { reason: 'restart_limit' } },
        },
      },
    },
  }));

// Leaves the task running, cut off once short of the limit, so the next start is the last straw.
export const crashTask = (database: string, task: TaskId | undefined) =>
  rewriteTask(database, task, (record) => {
    const { checkpoint } = record.state;

    if (checkpoint === undefined) throw new Error('The task has no checkpoint to run from.');

    return {
      type: 'task',
      value: {
        ...record,
        restarts: DEFAULT_RESTART_LIMIT - 1,
        state: { status: 'running', checkpoint },
      },
    };
  });
