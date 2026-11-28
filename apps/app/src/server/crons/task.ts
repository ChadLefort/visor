import type { Context } from '@earendil-works/chord/context';
import { defineTask, type TaskRuntime } from '@earendil-works/pi-durable';
import { lateRunGrace, nextRun } from '@visor/shared/cron-schedule';
import type { CronRun } from '@visor/shared/crons';
import { newChatKey } from '@visor/shared/tasks/local-tasks';

import type { AutomaticRunGate } from '~/server/automation/gate';
import { abortTask } from '~/server/runtime/harness';

import { type ChatState, CronsDoc, recordRun, runChat, type StoredCron } from './documents';

/**
 * Starts a run's chat under the given key; the key stays the same if the run is retried. `at` is
 * when the run was due, `manual` marks Run now, and `follow` sends the run to the chat the cron
 * continues, today's or one open until resolved, which already exists under the key. A run is
 * `skipped` when its script had nothing to say, its linked sources cannot run or the continued
 * chat is still on the last one or waiting on the owner's answer, and `started` with an error
 * when its Discord reply couldn't be set up.
 */
export type StartCronChat = (
  cron: StoredCron,
  chat: string,
  run: { at: string; signal?: AbortSignal; manual?: boolean; follow?: boolean },
) => Promise<{ status: 'started'; error?: string } | { status: 'skipped'; reason?: string }>;

type CronTaskInput = { id: string; revision: number; at: number };

/** The previous run's chat is still working: a scheduled run skips instead of piling on. */
export const OVERLAP = 'The previous run was still running.';

/** The continued chat asked the owner something: a scheduled run waits for the answer. */
export const AWAITING_ANSWER = 'The chat is waiting on your answer.';

const runError = (error: unknown) =>
  (error instanceof Error ? error.message : 'The run could not start.').slice(0, 500);

/** Starts a run's chat and says how it went, for scheduled runs and Run now alike. */
export const startRun = async (
  startChat: StartCronChat,
  cron: StoredCron,
  chat: string,
  run: Parameters<StartCronChat>[2],
): Promise<CronRun> => {
  const { at } = run;
  const manual = run.manual ? { manual: true } : {};

  try {
    const result = await startChat(cron, chat, run);
    const error = result.status === 'started' ? result.error : result.reason;

    return {
      at,
      status: result.status,
      ...(result.status === 'started' ? { chat } : {}),
      ...(error ? { error } : {}),
      ...manual,
    };
  } catch (error) {
    if (run.signal?.aborted) throw error;

    return { at, status: 'failed', error: runError(error), ...manual };
  }
};

const followingRuns = (cron: StoredCron, run: CronRun, at: number, finished: Date) => {
  const runs = [run];
  let next = nextRun(cron.schedule, cron.timeZone, finished, new Date(at));

  if (cron.script && run.status !== 'missed') {
    next = nextRun(cron.schedule, cron.timeZone, new Date(at));

    while (next && next <= finished) {
      runs.push({
        at: next.toISOString(),
        status: 'skipped',
        error: OVERLAP,
      });
      next = nextRun(cron.schedule, cron.timeZone, next);
    }
  }

  return { runs, next };
};

const finishRun = (
  stored: StoredCron,
  { runs, next, day }: { runs: CronRun[]; next: Date | undefined; day?: string },
) => {
  for (const run of runs) recordRun(stored, run, day);

  if (next) {
    stored.nextRunAt = next.toISOString();

    return;
  }

  // A one-off is done once it has run.
  stored.enabled = false;
  delete stored.nextRunAt;
  delete stored.task;
};

export type CronTaskDependencies = {
  startChat: StartCronChat;
  gate: AutomaticRunGate;
  /** Where the chat a cron continues stands, so a gone or resolved one gets a fresh chat. */
  chatState: ChatState;
};

type DueRun = CronTaskDependencies & {
  runtime: TaskRuntime<CronTaskInput, { phase: 'wait'; at: number }, string, object>;
  context: Context;
};

// A run on time starts unless automatic runs are paused or over the day's cap; a late one missed.
const dueRun = async (
  { startChat, gate, chatState, runtime, context }: DueRun,
  cron: StoredCron,
  at: number,
) => {
  const due = new Date(at).toISOString();

  if (runtime.now() - at > lateRunGrace(cron.schedule))
    return { run: { at: due, status: 'missed' as const } };

  const skip = await gate(`the ${cron.name} cron`);

  if (skip) return { run: { at: due, status: 'skipped' as const, error: skip } };

  const fresh = await runtime.memo(`chat:${at}`, newChatKey(), context);
  const { chat, day, follow } = await runChat(cron, due, fresh, chatState);
  const run = await startRun(startChat, cron, chat, { at: due, signal: runtime.signal, follow });

  return { run, day };
};

// Sleeps until each run is due, starts its chat and schedules the next one. Editing or switching
// a cron off bumps its revision, which retires this task in favor of a new one.
export const createCronTask = (dependencies: CronTaskDependencies) =>
  defineTask<CronTaskInput, { phase: 'wait'; at: number }, string>({
    name: 'durable.cron',
    version: 1,
    initial: ({ at }) => ({ phase: 'wait', at }),
    phases: {
      wait: async (task, runtime, context) => {
        const { id, revision } = task.input;
        const { at } = task.state.checkpoint;

        // Asleep until the run is due, holding nothing while it waits.
        if (at > runtime.now()) return runtime.sleepUntil(at, task.state.checkpoint, context);

        const cron = (await runtime.snapshot(CronsDoc, runtime.conversationId, context))?.crons[id];

        if (!cron?.enabled || cron.revision !== revision) {
          await runtime.commit(
            () => ({ status: 'terminal', outcome: { status: 'completed', result: 'replaced' } }),
            context,
          );

          return;
        }

        const { run, day } = await dueRun({ ...dependencies, runtime, context }, cron, at);
        const { runs, next } = followingRuns(cron, run, at, new Date(runtime.now()));

        await runtime.commit(async (tx) => {
          const stored = (await tx.doc(CronsDoc, runtime.conversationId)).crons[id];

          if (stored?.revision === revision) finishRun(stored, { runs, next, day });

          return next
            ? {
                status: 'sleeping',
                until: next.getTime(),
                checkpoint: { phase: 'wait', at: next.getTime() },
              }
            : { status: 'terminal', outcome: { status: 'completed', result: 'done' } };
        }, context);
      },
    },
    abort: abortTask,
  });

export type CronTask = ReturnType<typeof createCronTask>;
