import { getLogger } from '@logtape/logtape';
import {
  describeEnvironmentChanges,
  describeShellProblem,
  EnvironmentChangesSchema,
  SHELL_PROBLEMS,
} from '@visor/shared/background';
import * as z from 'zod';

import { controlSocketReadyAt } from './startup-timing';

const logger = getLogger(['visor', 'runtime']);

/**
 * What the desktop launcher does before its window shows the app. Several run side by side, so
 * each is the time since the launcher started when it ended, not since the step before.
 */
export const LAUNCH_STEPS = [
  'app code',
  'window setup',
  'native code',
  'window',
  'first frame',
  'runtime check',
  'environment from the last launch',
  'login shell',
  'backend spawned',
  'backend seen',
  'page loaded',
] as const;

export type LaunchStep = (typeof LAUNCH_STEPS)[number];

const Milliseconds = z.number().min(0).max(10_000_000);

/**
 * Where the backend's environment came from: the copy the last launch kept, with the login shell
 * read behind it, or the login shell itself. Names and short codes only, never a value.
 */
export const LaunchEnvironmentSchema = z.strictObject({
  from: z.enum(['last launch', 'login shell']),
  /** How the login shell, read behind the backend, differs from the copy it started with. */
  changes: z.optional(EnvironmentChangesSchema),
  /** Why the login shell couldn't be read, when it couldn't. */
  shell: z.optional(z.enum(SHELL_PROBLEMS)),
  /** Why the copy couldn't be read or kept, like a Keychain that refused without asking. */
  copy: z.optional(
    z.strictObject({
      problem: z.enum(['unreadable', 'invalid', 'not saved', 'too large']),
      code: z.optional(z.string().regex(/^[A-Z][A-Z0-9_]{0,63}$/)),
    }),
  ),
});

export type LaunchEnvironment = z.infer<typeof LaunchEnvironmentSchema>;

/**
 * The launcher's times, in milliseconds since its process started. Numbers and step names only:
 * the launcher has no log of its own, so it hands them to the backend's.
 */
export const LaunchTimingSchema = z.strictObject({
  steps: z.array(z.tuple([z.enum(LAUNCH_STEPS), Milliseconds])).max(LAUNCH_STEPS.length),
  /** How long the owner's login shell took, which runs beside the window opening. */
  loginShell: Milliseconds.optional(),
  /** When the launcher started, in milliseconds since the epoch, to line its times up with the backend's. */
  launchedAt: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).optional(),
  environment: LaunchEnvironmentSchema.optional(),
});

export type LaunchTiming = z.infer<typeof LaunchTimingSchema>;

/**
 * How long after the backend's control socket answered the launcher saw it, where both are known:
 * the poll's delay, and whatever kept the launcher busy meanwhile.
 */
const seenAfter = ({ steps, launchedAt }: LaunchTiming, readyAt: number | undefined) => {
  const seen = steps.find(([name]) => name === 'backend seen')?.[1];

  return launchedAt === undefined || seen === undefined || readyAt === undefined
    ? []
    : [
        `seen ${Math.round(launchedAt + seen - readyAt)} ms after the backend's control socket answered`,
      ];
};

// The login shell, when the backend started from the last launch's copy, ran behind it.
const loginShellPhase = ({ loginShell, environment }: LaunchTiming, at: number) => {
  const behind = environment?.from === 'last launch' ? ' behind the backend' : '';
  const took = loginShell === undefined ? '' : ` (took ${Math.round(loginShell)} ms)`;

  return `login shell at ${Math.round(at)} ms${behind}${took}`;
};

export const launchSummary = (timing: LaunchTiming, readyAt?: number) => {
  const ordered = timing.steps.toSorted(([, a], [, b]) => a - b);

  const phases = ordered.map(([name, at]) =>
    name === 'login shell' ? loginShellPhase(timing, at) : `${name} at ${Math.round(at)} ms`,
  );

  // The launch ends with the app's page; a login shell read behind it can end later.
  const total =
    timing.steps.find(([name]) => name === 'page loaded')?.[1] ?? ordered.at(-1)?.[1] ?? 0;

  return {
    total: Math.round(total),
    phases: [...phases, ...seenAfter(timing, readyAt)].join(', '),
  };
};

const COPY_PROBLEMS = {
  unreadable:
    "Visor couldn't read its copy of the login environment from the Keychain without asking, so it waited for the login shell.",
  invalid:
    "Visor's copy of the login environment was for another install or account, so it waited for the login shell.",
  'not saved':
    "Visor couldn't keep a copy of the login environment in the Keychain, so the next launch waits for the login shell.",
  'too large':
    'The login environment is too large to keep a copy of, so the next launch waits for the login shell.',
} as const;

const logLaunchEnvironment = ({ from, changes, shell, copy }: LaunchEnvironment) => {
  if (changes)
    logger.info(
      'The login environment changed since the last launch ({names}). This backend keeps the one it started with; restart it to apply the change.',
      { names: describeEnvironmentChanges(changes) },
    );

  if (shell)
    logger.warning(
      from === 'last launch'
        ? "Visor couldn't read the login shell behind the backend ({reason}), so the backend runs with the environment from an earlier launch. Each launch says so until a read succeeds."
        : "Visor couldn't read the login shell while the window opened ({reason}), so the backend read it itself.",
      { reason: describeShellProblem(shell) },
    );

  if (copy)
    logger.warning('{problem}{code}', {
      problem: COPY_PROBLEMS[copy.problem],
      code: copy.code ? ` ${copy.code}` : '',
    });
};

/** The launcher's line, in the backend's log beside the backend's own start. */
export const logLaunchTiming = (timing: LaunchTiming) => {
  logger.info(
    'Visor launched in {total} ms: {phases}',
    launchSummary(timing, controlSocketReadyAt()),
  );

  if (timing.environment) logLaunchEnvironment(timing.environment);
};
