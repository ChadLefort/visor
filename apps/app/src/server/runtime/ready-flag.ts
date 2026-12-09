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
