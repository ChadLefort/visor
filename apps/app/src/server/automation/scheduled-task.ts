import type { Context } from '@earendil-works/chord/context';

type Started = { revision: number; force?: boolean };

export const currentSettings = <S extends { enabled: boolean }>(
  saved: { settings?: S; revision: number } | undefined,
  { revision, force }: Started,
) =>
  saved?.settings && saved.revision === revision && (saved.settings.enabled || force)
    ? saved.settings
    : undefined;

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
