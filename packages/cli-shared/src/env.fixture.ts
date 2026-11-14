/**
 * Puts `process.env` back to `saved` in place. Assigning a copy to `process.env` swaps Bun's live
 * environment for a plain object: `Bun.env` and `Bun.spawn` keep what was set before the swap and
 * never see what's set after it, while Node's `child_process` does.
 */
export const restoreEnv = (saved: Record<string, string | undefined>) => {
  for (const key of Object.keys(process.env)) if (!(key in saved)) delete process.env[key];

  Object.assign(process.env, saved);
};
