import { getLogger } from '@logtape/logtape';
import { describeShellProblem, SHELL_PROBLEMS } from '@visor/shared/background/background';
import * as z from 'zod';

import { controlSocketReadyAt } from './startup-timing';

const logger = getLogger(['visor', 'runtime']);

const LAUNCH_STEPS = [
  'app code',
  'window setup',
  'native code',
  'window',
  'first frame',
  'runtime check',
  'login shell',
  'backend spawned',
  'backend seen',
  'page loaded',
] as const;

export type LaunchStep = (typeof LAUNCH_STEPS)[number];

const Milliseconds = z.number().min(0).max(10_000_000);

/**
 * The launcher's times, in milliseconds since its process started. Numbers and step names only:
 * the launcher has no log of its own, so it hands them to the backend's.
 */
export const LaunchTimingSchema = z.strictObject({
  steps: z.array(z.tuple([z.enum(LAUNCH_STEPS), Milliseconds])).max(LAUNCH_STEPS.length),
  loginShell: Milliseconds.optional(),
  launchedAt: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).optional(),
  shellProblem: z.enum(SHELL_PROBLEMS).optional(),
});

export type LaunchTiming = z.infer<typeof LaunchTimingSchema>;

const seenAfter = ({ steps, launchedAt }: LaunchTiming, readyAt: number | undefined) => {
  const seen = steps.find(([name]) => name === 'backend seen')?.[1];

  return launchedAt === undefined || seen === undefined || readyAt === undefined
    ? []
    : [
        `seen ${Math.round(launchedAt + seen - readyAt)} ms after the backend's control socket answered`,
      ];
};

const launchSummary = (timing: LaunchTiming, readyAt?: number) => {
  const ordered = timing.steps.toSorted(([, a], [, b]) => a - b);

  const phases = ordered.map(([name, at]) =>
    name === 'login shell' && timing.loginShell !== undefined
      ? `login shell at ${Math.round(at)} ms (took ${Math.round(timing.loginShell)} ms)`
      : `${name} at ${Math.round(at)} ms`,
  );

  const total =
    timing.steps.find(([name]) => name === 'page loaded')?.[1] ?? ordered.at(-1)?.[1] ?? 0;

  return {
    total: Math.round(total),
    phases: [...phases, ...seenAfter(timing, readyAt)].join(', '),
  };
};

export const logLaunchTiming = (timing: LaunchTiming) => {
  logger.info(
    'Visor launched in {total} ms: {phases}',
    launchSummary(timing, controlSocketReadyAt()),
  );

  if (timing.shellProblem) {
    logger.warning(
      "Visor couldn't read the login shell while the window opened ({reason}), so the backend read it itself.",
      { reason: describeShellProblem(timing.shellProblem) },
    );
  }
};
