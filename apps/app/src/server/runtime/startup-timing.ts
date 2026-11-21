import { getLogger } from '@logtape/logtape';

const logger = getLogger(['visor', 'runtime']);

/** A backend start's steps, in order; each one's time runs from the end of the step before. */
type Step = 'daemon code' | 'server bundle' | 'profile' | 'app' | 'listening' | 'control socket';

/** Parts timed inside a step, or before the exec, shown beside the step they belong to. */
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
  // What's left of the step once these are counted is other work the event loop ran meanwhile.
  'control socket': ['owner check', 'sharing', 'control files'],
};

export type StartupTiming = {
  steps: [Step, number][];
  parts: Partial<Record<Part, number>>;
  /** How long the process that read the owner's environment ran before it replaced itself. */
  beforeExec?: number;
  /** Or, started by the launcher with its environment, from its spawn to this process's start. */
  spawned?: number;
  /** Which build is starting, like `0.1.0 (abc123def)`, so a log always says what wrote it. */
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

/** Which build is starting, for the start's line. */
export const noteStartupBuild = (build: string) => {
  timing.build ??= build;
};

/** Which build this process started as, once the daemon noted it. */
export const startupBuild = () => timing.build;

/** Marks the end of a step; only a start's first mark of each counts. */
export const markStartup = (step: Step) => {
  if (!timing.logged && !timing.steps.some(([name]) => name === step))
    timing.steps.push([step, performance.now()]);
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

/**
 * The ready flag as the launcher passes it, with when it spawned the backend, as `<flag>=at<epoch
 * ms>`, so the log can say how long the process took to start.
 */
export const readyFlagSpawnedAt = (flag: string, at = Date.now()) => `${flag}=at${Math.trunc(at)}`;

/** Whether `argument` is the ready flag, with the times it carries when they're well formed. */
export const parseReadyFlag = (flag: string, argument: string | undefined) => {
  if (argument === flag) return { ready: true };

  if (!argument?.startsWith(`${flag}=`)) return { ready: false };

  const value = argument.slice(flag.length + 1);
  const carried = /^(\d{1,7}):(\d{1,7})$/.exec(value);
  const spawnedAt = /^at(\d{13})$/.exec(value);

  if (carried) return { ready: true, beforeExec: Number(carried[1]), shellMs: Number(carried[2]) };

  return spawnedAt ? { ready: true, spawnedAt: Number(spawnedAt[1]) } : { ready: true };
};

/** Whether `argument` is the ready flag, keeping the times it carries for the start's log. */
export const takeReadyFlag = (flag: string, argument: string | undefined) => {
  const { ready, beforeExec, shellMs, spawnedAt } = parseReadyFlag(flag, argument);

  if (beforeExec !== undefined && shellMs !== undefined) {
    timing.beforeExec = beforeExec;
    timing.parts['login shell'] = shellMs;
  }

  // A clock that moved backwards between the two reads counts as no time at all.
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

/** The start's total and each step's time, in milliseconds from process start. */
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

/** When this start's control socket answered, in milliseconds since the epoch. */
export const controlSocketReadyAt = () => {
  const ready = timing.steps.find(([name]) => name === 'control socket')?.[1];

  return ready === undefined ? undefined : performance.timeOrigin + ready;
};

/** Logs the start's steps once, from process start, before the exec too when the daemon had one. */
export const logStartupTiming = () => {
  if (timing.logged) return;

  timing.logged = true;
  logger.info('Visor started in {total} ms{build}: {phases}', startupSummary(timing));
};
