import { getLogger } from '@logtape/logtape';
import * as z from 'zod';

const logger = getLogger(['visor', 'runtime']);

/**
 * What the desktop launcher does before its window shows the app. Several run side by side, so
 * each is the time since the launcher started when it ended, not since the step before.
 */
export const LAUNCH_STEPS = [
  'app code',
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
  /** How long the owner's login shell took, which runs beside the window opening. */
  loginShell: Milliseconds.optional(),
});

export type LaunchTiming = z.infer<typeof LaunchTimingSchema>;

export const launchSummary = ({ steps, loginShell }: LaunchTiming) => {
  const ordered = steps.toSorted(([, a], [, b]) => a - b);

  const phases = ordered.map(([name, at]) =>
    name === 'login shell' && loginShell !== undefined
      ? `${name} at ${Math.round(at)} ms (took ${Math.round(loginShell)} ms)`
      : `${name} at ${Math.round(at)} ms`,
  );

  return { total: Math.round(ordered.at(-1)?.[1] ?? 0), phases: phases.join(', ') };
};

/** The launcher's line, in the backend's log beside the backend's own start. */
export const logLaunchTiming = (timing: LaunchTiming) =>
  logger.info('Visor launched in {total} ms: {phases}', launchSummary(timing));
