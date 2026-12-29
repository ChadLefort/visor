import type { Context } from '@earendil-works/chord/context';
import type { Task, TaskId, Tx } from '@earendil-works/pi-durable';
import type { AgentSettings } from '@visor/shared/models/model-options';

import { checkChosenModel } from '~/server/chats/chosen-model';
import { startBackgroundTask } from '~/server/runtime/harness';

type Started = { revision: number; force?: boolean };

export const currentSettings = <S extends { enabled: boolean }>(
  saved: { settings?: S; revision: number } | undefined,
  { revision, force }: Started,
) =>
  saved?.settings && saved.revision === revision && (saved.settings.enabled || force)
    ? saved.settings
    : undefined;

export const checkedModel = async <S extends { model?: AgentSettings }>(
  checkModel: (model: AgentSettings) => Promise<AgentSettings>,
  settings: S,
) =>
  settings.model
    ? { ...settings, model: await checkChosenModel(checkModel, settings.model) }
    : settings;

type Scheduled = { revision: number; nextAt?: number; task?: TaskId };

export const schedule = async <S extends { phase: string }, R, H extends object>(
  tx: Tx,
  task: Task<{ revision: number; at: number }, S, R, H>,
  state: Scheduled,
  at: number | undefined,
) => {
  state.nextAt = at;
  state.task =
    at === undefined
      ? undefined
      : await startBackgroundTask(tx, task, { revision: state.revision, at });
};

type Waiting = { phase: 'wait'; at: number };

type WaitingRuntime = {
  now: () => number;
  signal: AbortSignal;
  sleepUntil: (until: number, checkpoint: Waiting, context: Context) => Promise<void>;
};

export const waitThenRun = async (
  { runtime, context }: { runtime: WaitingRuntime; context: Context },
  at: number,
  run: () => Promise<unknown>,
  fail: (error: unknown) => Promise<unknown>,
) => {
  if (at > runtime.now()) return runtime.sleepUntil(at, { phase: 'wait', at }, context);

  try {
    await run();
  } catch (error) {
    if (runtime.signal.aborted) throw error;

    await fail(error);
  }
};
