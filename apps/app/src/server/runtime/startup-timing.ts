import { getLogger } from '@logtape/logtape';

const logger = getLogger(['visor', 'runtime']);

type Step = 'daemon code' | 'server bundle' | 'profile' | 'app' | 'listening' | 'control socket';

type Part =
  | 'login shell'
  | 'migrations'
  | 'settings'
  | 'services'
  | 'sandbox rules'
  | 'tools'
  | 'Pi Durable'
  | 'chat setup'
  | 'projects'
  | 'link'
  | 'revive'
  | 'api'
  | 'owner check'
  | 'sharing'
  | 'control files';

// The app's parts run one after another, so what they leave out of the step is the rest of its work,
// or other work the event loop ran meanwhile.
const PARTS_OF: Partial<Record<Step | 'before exec' | 'process start', Part[]>> = {
  'before exec': ['login shell'],
  profile: ['migrations'],
  app: [
    'settings',
    'services',
    'sandbox rules',
    'tools',
    'Pi Durable',
    'chat setup',
    'projects',
    'link',
    'revive',
    'api',
  ],
  'control socket': ['owner check', 'sharing', 'control files'],
};

export type StartupTiming = {
  steps: [Step, number][];
  parts: Partial<Record<Part, number>>;
  beforeExec?: number;
  spawned?: number;
  build?: string;
  logged: boolean;
};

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

/**
 * The daemon's ready flag with how long the process before the exec ran and its login shell took,
 * as `<flag>=<ms>:<ms>`. Only numbers cross the exec, in the arguments, since the environment
 * would reach every command the backend runs.
 */
export const readyFlagWithTiming = (flag: string, shellMs: number) =>
  `${flag}=${Math.round(performance.now())}:${Math.round(shellMs)}`;

export const readyFlagSpawnedAt = (flag: string, at = Date.now()) => `${flag}=at${Math.trunc(at)}`;

export const parseReadyFlag = (flag: string, argument: string | undefined) => {
  if (argument === flag) return { ready: true };

  if (!argument?.startsWith(`${flag}=`)) return { ready: false };

  const value = argument.slice(flag.length + 1);
  const carried = /^(\d{1,7}):(\d{1,7})$/.exec(value);
  const spawnedAt = /^at(\d{13})$/.exec(value);

  if (carried) return { ready: true, beforeExec: Number(carried[1]), shellMs: Number(carried[2]) };

  return spawnedAt ? { ready: true, spawnedAt: Number(spawnedAt[1]) } : { ready: true };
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

const describe = (
  { parts: timed }: StartupTiming,
  name: Step | 'before exec' | 'process start',
  ms: number,
) => {
  const parts = (PARTS_OF[name] ?? []).flatMap((part) => {
    const value = timed[part];

    return value === undefined ? [] : [`${part} ${Math.round(value)} ms`];
  });

  return `${name} ${Math.round(ms)} ms${parts.length ? ` (${parts.join(', ')})` : ''}`;
};

export const startupSummary = (recorded: StartupTiming) => {
  const before = recorded.beforeExec ?? recorded.spawned ?? 0;
  let previous = 0;

  const steps = recorded.steps.map(([name, at]) => {
    const step = describe(recorded, name, at - previous);

    previous = at;

    return step;
  });

  const phases = [
    ...(recorded.beforeExec === undefined ? [] : [describe(recorded, 'before exec', before)]),
    ...(recorded.spawned === undefined ? [] : [describe(recorded, 'process start', before)]),
    ...steps,
  ];

  return {
    total: Math.round(before + previous),
    build: recorded.build ? `, build ${recorded.build}` : '',
    phases: phases.join(', '),
  };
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
