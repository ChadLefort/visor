import type {
  LaunchEnvironment,
  LaunchStep,
  LaunchTiming,
} from '../src/server/runtime/launch-timing';

/** The native launcher's start, as it hands it to the app's code: milliseconds since the epoch. */
const LAUNCHED_AT = 'VISOR_LAUNCHED_AT_MS';

// Only a start in the last few minutes counts; anything else falls back to this code's own start.
const RECENT_MS = 10 * 60_000;

/**
 * When the launcher process started. The app's code runs in a worker whose own clock starts later,
 * so the native launcher hands its start time over; run any other way, it's the worker's start.
 */
export const launchStart = (env: NodeJS.ProcessEnv = process.env, now = Date.now()) => {
  const value = env[LAUNCHED_AT];
  const at = value && /^\d{1,15}$/.test(value) ? Number(value) : Number.NaN;

  return at <= now && now - at < RECENT_MS ? at : performance.timeOrigin;
};

/** The launcher's own times, for the backend's log once the window has the app. */
export const createLaunchClock = (started = launchStart(), now = () => Date.now()) => {
  const steps = new Map<LaunchStep, number>();
  let loginShell: number | undefined;
  let environment: LaunchEnvironment | undefined;

  return {
    /** Keeps a step's first end only, so a step that happens again doesn't move it. */
    mark: (step: LaunchStep) => {
      if (!steps.has(step)) steps.set(step, Math.max(0, now() - started));
    },
    loginShell: (ms: number) => {
      loginShell ??= ms;
    },
    /** Where the backend's environment came from, and what the login shell changed since. */
    environment: (launched: LaunchEnvironment) => {
      environment ??= launched;
    },
    timing: (): LaunchTiming => ({
      steps: [...steps],
      launchedAt: Math.round(started),
      ...(loginShell === undefined ? {} : { loginShell }),
      ...(environment ? { environment } : {}),
    }),
  };
};

export type LaunchClock = ReturnType<typeof createLaunchClock>;
