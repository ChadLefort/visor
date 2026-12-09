import type {
  LaunchEnvironment,
  LaunchStep,
  LaunchTiming,
} from '../src/server/runtime/launch-timing';

const LAUNCHED_AT = 'VISOR_LAUNCHED_AT_MS';

const RECENT_MS = 10 * 60_000;

/**
 * When the launcher process started. The app's code runs in a worker whose own clock starts later,
 * so the native launcher hands its start time over; run any other way, it's the worker's start.
 */
const launchStart = (env: NodeJS.ProcessEnv, now: number) => {
  const value = env[LAUNCHED_AT];
  const at = value && /^\d{1,15}$/.test(value) ? Number(value) : Number.NaN;

  return at <= now && now - at < RECENT_MS ? at : performance.timeOrigin;
};

export const createLaunchClock = (env: NodeJS.ProcessEnv = process.env, now = () => Date.now()) => {
  const started = launchStart(env, now());
  const steps = new Map<LaunchStep, number>();
  let loginShell: number | undefined;
  let environment: LaunchEnvironment | undefined;

  return {
    mark: (step: LaunchStep) => {
      if (!steps.has(step)) steps.set(step, Math.max(0, now() - started));
    },
    loginShell: (ms: number) => {
      loginShell ??= ms;
    },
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
