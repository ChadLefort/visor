import { chmod, mkdir } from 'node:fs/promises';

import type { Context } from '@earendil-works/chord/context';
import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { CacheRetention, Models } from '@earendil-works/pi-ai';
import {
  type ConversationId,
  createRegistry,
  Harness,
  type RunningTask,
  type Storage,
  type Task,
  type TaskId,
  type TaskOptions,
  type TaskRuntime,
  type Tx,
} from '@earendil-works/pi-durable';
import { openNodeSqliteStorage } from '@earendil-works/pi-durable/storage/sqlite/node';
import { getLogger } from '@logtape/logtape';

import { profilePaths } from '@/server/database/profile-paths';
import { observeRunEnds, runStats } from '@/server/error-reports/run-stats';
import { chatShell } from '@/server/processes/environment';
import type { Config } from '@/server/runtime/config';
import { folderOrHome } from '@/server/runtime/home';
import { BoardDoc } from '@/server/workflow/documents';

const context = BACKGROUND_CONTEXT;

export const openStorage = async (config: Config, storage?: Storage) => {
  if (storage) return storage;

  await mkdir(profilePaths(config.database).root, { recursive: true, mode: 0o700 });

  const opened = await openNodeSqliteStorage(config.database);

  await chmod(config.database, 0o600);

  return opened;
};

/**
 * What every profile has before anything reads it or resumes work, like notice tracking, which must
 * start before recovered runs finish. It runs as the profile is opened, so older profiles get it too.
 */
export type ProfileSetup = (tx: Tx, root: ConversationId) => Promise<void>;

export const openHarness = async (
  storage: Storage,
  models: Models,
  registry: ReturnType<typeof createRegistry>,
  cacheRetention: () => CacheRetention,
  { setUp, now }: { setUp: ProfileSetup; now?: (() => number) | undefined },
) => {
  const harness = await Harness.open(
    storage,
    {
      models,
      registry,
      settings: {
        toolExecution: 'sequential',
        // Read on every request, so the cache length Settings picks applies from the next turn.
        get stream() {
          return { cacheRetention: cacheRetention() };
        },
        retry: { maxRetries: 3 },
        // Pi Durable stores this progress about once a second; conversation streams follow the
        // live state meanwhile.
        progress: { partialIntervalMs: 80 },
        compaction: { enabled: true },
      },
      env: async ({ cwd }) => chatShell(await folderOrHome(cwd)),
      now,
      onReport: (report) => {
        const task = 'task' in report ? report.task : undefined;
        const logger = getLogger(['visor', 'durable']);
        // Which model the failed work ran on, for the report's tags.
        const running = task && runStats.modelOf(task.conversationId);

        if (!task) {
          logger.error('Pi Durable reported {type}.', { type: report.kind, error: report.error });

          return;
        }

        logger.error('Pi Durable reported {type} for {kind} {id}.', {
          type: report.kind,
          kind: task.kind,
          id: task.id,
          error: report.error,
          ...running,
        });
      },
    },
    context,
  );

  observeRunEnds(harness);

  const root = await harness.root(context, {
    init: async (tx, id) => {
      await tx.doc(BoardDoc, id);
    },
  });

  await root.commit((tx) => setUp(tx, root.id), context);

  return { harness, root };
};

// A task with nothing to tidy up on Stop just ends.
export const abortTask = <I, S, R, H extends object>(
  _task: RunningTask<I, S, R>,
  runtime: TaskRuntime<I, S, R, H>,
  context: Context,
) => runtime.commit(() => ({ status: 'terminal', outcome: { status: 'aborted' } }), context);

/**
 * Starts a task its conversation owns but whose Stop, idle waits and cascades leave it alone. The
 * scheduler picks it up once the commit lands, or when the application resumes it at open.
 */
export const startBackgroundTask = <I, S extends { phase: string }, R, H extends object>(
  tx: Tx,
  task: Task<I, S, R, H>,
  input: I,
  options?: Pick<TaskOptions, 'abandonOnRestart'>,
) =>
  tx.createTask(task, input, { ownership: { kind: 'conversation' }, background: true, ...options });

/**
 * Starts a background task for the profile unless the stored one is still going, and returns the new
 * task's id to store.
 */
export const ensureTask = async <I, S extends { phase: string }, R, H extends object>(
  tx: Tx,
  stored: string | undefined,
  task: Task<I, S, R, H>,
  input: I,
) => {
  const live = stored && (await tx.task(Number(stored) as TaskId));

  if (live && !['completing', 'terminal'].includes(live.state.status)) return undefined;

  return String(await startBackgroundTask(tx, task, input));
};
