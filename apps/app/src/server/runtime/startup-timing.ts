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
  | 'sharing'
  | 'control files';

// The app's parts run one after another, so what they leave out of the step is the rest of its work,
// or other work the event loop ran meanwhile.
const PARTS_OF: Partial<Record<Step | 'before exec', Part[]>> = {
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
  'control socket': ['sharing', 'control files'],
};

export type StartupTiming = {
  steps: [Step, number][];
  parts: Partial<Record<Part, number>>;
  /** How long the process that read the owner's environment ran before it replaced itself. */
  beforeExec?: number;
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

/** Whether `argument` is the ready flag, with the times it carries when they're well formed. */
export const parseReadyFlag = (flag: string, argument: string | undefined) => {
  if (argument === flag) return { ready: true };

  if (!argument?.startsWith(`${flag}=`)) return { ready: false };

  const carried = /^(\d{1,7}):(\d{1,7})$/.exec(argument.slice(flag.length + 1));

  return carried
    ? { ready: true, beforeExec: Number(carried[1]), shellMs: Number(carried[2]) }
    : { ready: true };
};

/** Whether `argument` is the ready flag, keeping the times it carries for the start's log. */
export const takeReadyFlag = (flag: string, argument: string | undefined) => {
  const { ready, beforeExec, shellMs } = parseReadyFlag(flag, argument);

  if (beforeExec !== undefined && shellMs !== undefined) {
    timing.beforeExec = beforeExec;
    timing.parts['login shell'] = shellMs;
  }

  return ready;
};

const describe = ({ parts: timed }: StartupTiming, name: Step | 'before exec', ms: number) => {
  const parts = (PARTS_OF[name] ?? []).flatMap((part) => {
    const value = timed[part];

    return value === undefined ? [] : [`${part} ${Math.round(value)} ms`];
  });

  return `${name} ${Math.round(ms)} ms${parts.length ? ` (${parts.join(', ')})` : ''}`;
};

/** The start's total and each step's time, in milliseconds from process start. */
export const startupSummary = (recorded: StartupTiming) => {
  const before = recorded.beforeExec ?? 0;
  let previous = 0;

  const steps = recorded.steps.map(([name, at]) => {
    const step = describe(recorded, name, at - previous);

    previous = at;

    return step;
  });

  const phases = [
    ...(recorded.beforeExec === undefined ? [] : [describe(recorded, 'before exec', before)]),
    ...steps,
  ];

  return { total: Math.round(before + previous), phases: phases.join(', ') };
};

/** Logs the start's steps once, from process start, before the exec too when the daemon had one. */
export const logStartupTiming = () => {
  if (timing.logged) return;

  timing.logged = true;
  logger.info('Visor started in {total} ms: {phases}', startupSummary(timing));
};
