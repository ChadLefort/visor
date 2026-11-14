// A server that dies soon after starting will do it again, like one whose toolchain is broken.
const SOON_MS = 60_000;
const WITHIN_MS = 5 * 60_000;
const TIMES = 3;

/**
 * Remembers servers that keep dying, so each window coming back to one doesn't start it again for
 * nothing. It clears up by itself, so a fixed toolchain works without restarting Visor.
 */
export const createCrashGuard = (now: () => number = Date.now) => {
  const exits = new Map<string, number[]>();

  const recent = (key: string) => (exits.get(key) ?? []).filter((at) => now() - at < WITHIN_MS);

  return {
    exited: (key: string, startedAt: number) => {
      if (now() - startedAt < SOON_MS) exits.set(key, [...recent(key), now()]);
    },
    keepsStopping: (key: string) => recent(key).length >= TIMES,
  };
};
