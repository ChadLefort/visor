import { getLogger } from '@logtape/logtape';

import { parseReadyFlag } from './ready-flag';
import { startupSummary } from './startup-summary';
import type { Part, StartupTiming, Step } from './startup-summary';

const logger = getLogger(['visor', 'runtime']);

declare global {
  // Run from source, the daemon and the server bundle each load this module, so the process keeps it.
  var __visorStartupTiming: StartupTiming | undefined;
}

const timing: StartupTiming = (globalThis.__visorStartupTiming ??= {
  steps: [],
  parts: {},
  logged: false,
});

export const noteStartupBuild = (build: string) => {
  timing.build ??= build;
};

export const startupBuild = () => timing.build;

export const markStartup = (step: Step) => {
  if (!timing.logged && !timing.steps.some(([name]) => name === step)) {
    timing.steps.push([step, performance.now()]);
  }
};

const keepPart = (part: Part, started: number) => {
  if (!timing.logged) timing.parts[part] ??= performance.now() - started;
};

export const timeStartup = <T>(part: Part, run: () => T): T => {
  const started = performance.now();
  const result = run();

  keepPart(part, started);

  return result;
};

export const timeStartupAsync = async <T>(part: Part, run: () => Promise<T>): Promise<T> => {
  const started = performance.now();
  const result = await run();

  keepPart(part, started);

  return result;
};

export const takeReadyFlag = (flag: string, argument: string | undefined) => {
  const { ready, beforeExec, shellMs, spawnedAt } = parseReadyFlag(flag, argument);

  if (beforeExec !== undefined && shellMs !== undefined) {
    timing.beforeExec = beforeExec;
    timing.parts['login shell'] = shellMs;
  }

  if (spawnedAt !== undefined) timing.spawned = Math.max(0, performance.timeOrigin - spawnedAt);

  return ready;
};

export const controlSocketReadyAt = () => {
  const ready = timing.steps.find(([name]) => name === 'control socket')?.[1];

  return ready === undefined ? undefined : performance.timeOrigin + ready;
};

export const logStartupTiming = () => {
  if (timing.logged) return;

  timing.logged = true;
  logger.info('Visor started in {total} ms{build}: {phases}', startupSummary(timing));
};
