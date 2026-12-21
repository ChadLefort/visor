import { chmod, mkdir } from 'node:fs/promises';

import type { Context } from '@earendil-works/chord/context';
import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { CacheRetention, Models } from '@earendil-works/pi-ai';
import type {
  ConversationId,
  createRegistry,
  Report,
  RunningTask,
  Storage,
  Task,
  TaskId,
  TaskOptions,
  TaskRuntime,
  Tx,
} from '@earendil-works/pi-durable';
import { Harness } from '@earendil-works/pi-durable';
import type { ExecutionEnv } from '@earendil-works/pi-durable/env';
import { openNodeSqliteStorage } from '@earendil-works/pi-durable/storage/sqlite/node';
import { getLogger } from '@logtape/logtape';

import { profilePaths } from '~/server/database/profile-paths';
import { errorReporter } from '~/server/error-reports/reporter';
import { createRunStats, observeRunEnds } from '~/server/error-reports/run-stats';
import type { RunStats } from '~/server/error-reports/run-stats';
import { chatShell } from '~/server/processes/environment';
import type { Config } from '~/server/runtime/config';
import { durableId } from '~/server/runtime/durable-ids';
import { directoryOrHome } from '~/server/runtime/home';
import { BoardDoc } from '~/server/workflow/documents';

const context = BACKGROUND_CONTEXT;

// oxlint-disable-next-line visor/comments -- Anthropic asks for 16k to 64k, and Pi caps a summary at 80% of the reserve
// Opus 5.6 can end without a summary under Pi's default cap of 13k tokens. This one allows 64k.
const LONG_SUMMARIES = { reserveTokens: 80_000 };

const COMPACTION = {
  enabled: true,
  modelOverrides: {
    'anthropic/claude-opus-5-6': LONG_SUMMARIES,
    'claude-code/claude-opus-5-6': LONG_SUMMARIES,
  },
};

export const openStorage = async (config: Config, storage?: Storage) => {
  if (storage) return storage;

  await mkdir(profilePaths(config.database).root, { recursive: true, mode: 0o700 });

  const opened = await openNodeSqliteStorage(config.database);

  await chmod(config.database, 0o600);

  return opened;
};

export type ProfileSetup = (tx: Tx, root: ConversationId) => Promise<void>;

const logDurableReport = (report: Report, runStats: RunStats) => {
  const task = 'task' in report ? report.task : undefined;
  const logger = getLogger(['visor', 'durable']);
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
};

export const openHarness = async (
  storage: Storage,
  models: Models,
  registry: ReturnType<typeof createRegistry>,
  cacheRetention: () => CacheRetention,
  {
    setUp,
    now,
    runStats = createRunStats(errorReporter),
    shell = chatShell,
  }: {
    setUp: ProfileSetup;
    now?: (() => number) | undefined;
    runStats?: RunStats;
    shell?: ((cwd: string) => ExecutionEnv) | undefined;
  },
) => {
  const harness = await Harness.open(
    storage,
    {
      models,
      registry,
      settings: {
        toolExecution: 'sequential',
        // Read on every request so cache retention changes in Settings apply on the next turn.
        get stream() {
          return { cacheRetention: cacheRetention() };
        },
        retry: { maxRetries: 3 },
        // Pi Durable flushes progress ~1/s; conversation streams follow live state meanwhile.
        progress: { partialIntervalMs: 80 },
        compaction: COMPACTION,
      },
      env: async ({ cwd }) => shell(await directoryOrHome(cwd)),
      now,
      onReport: (report) => logDurableReport(report, runStats),
    },
    context,
  );

  const observation = observeRunEnds(harness, runStats);
  const close = harness.close.bind(harness);

  harness.close = (closeContext) => {
    observation.detach();

    return close(closeContext);
  };

  const root = await harness.root(context, {
    init: async (tx, id) => {
      await tx.doc(BoardDoc, id);
    },
  });

  await root.commit((tx) => setUp(tx, root.id), context);

  return { harness, root };
};

export const abortTask = <I, S, R, H extends object>(
  _task: RunningTask<I, S, R>,
  runtime: TaskRuntime<I, S, R, H>,
  context: Context,
) => runtime.commit(() => ({ status: 'terminal', outcome: { status: 'aborted' } }), context);

export const startBackgroundTask = <I, S extends { phase: string }, R, H extends object>(
  tx: Tx,
  task: Task<I, S, R, H>,
  input: I,
  options?: Pick<TaskOptions, 'abandonOnRestart'>,
) =>
  tx.createTask(task, input, { ownership: { kind: 'conversation' }, background: true, ...options });

export const ensureTask = async <I, S extends { phase: string }, R, H extends object>(
  tx: Tx,
  stored: string | undefined,
  task: Task<I, S, R, H>,
  input: I,
) => {
  const live = stored && (await tx.task(durableId<TaskId>(Number(stored))));

  if (live && !['completing', 'terminal'].includes(live.state.status)) return undefined;

  return String(await startBackgroundTask(tx, task, input));
};
