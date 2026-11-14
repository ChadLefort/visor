/** Env keys that conflict with Nx-injected `FORCE_COLOR` on forked workers (Node warns when both are set). */
const COLOR_SUPPRESS_ENV_KEYS = ['NO_COLOR', 'NODE_DISABLE_COLORS'] as const;

/**
 * Remove color-suppression variables inherited from IDEs/CI (`NO_COLOR`, `NODE_DISABLE_COLORS`).
 * Nx and Vitest workers set their own `FORCE_COLOR`; keeping `NO_COLOR` causes Node warnings.
 */
export const stripConflictingColorEnv = (env: NodeJS.ProcessEnv): NodeJS.ProcessEnv => {
  const next = { ...env };

  for (const key of COLOR_SUPPRESS_ENV_KEYS) {
    delete next[key];
  }

  return next;
};

const toStringEnv = (env: NodeJS.ProcessEnv): Record<string, string> =>
  Object.fromEntries(
    Object.entries(env).filter((entry): entry is [string, string] => typeof entry[1] === 'string'),
  );

/**
 * Normalize env for child processes spawned by pid.
 * Strips conflicting suppressors and drops inherited `FORCE_COLOR=0|false` so Nx can apply its own rules.
 */
export const normalizeSubprocessColorEnv = (
  env: NodeJS.ProcessEnv,
  overrides?: Record<string, string>,
): Record<string, string> => {
  const next = toStringEnv(stripConflictingColorEnv(env));

  if (next.FORCE_COLOR === '0' || next.FORCE_COLOR === 'false') {
    delete next.FORCE_COLOR;
  }

  if (overrides) {
    Object.assign(next, overrides);
  }

  return next;
};
