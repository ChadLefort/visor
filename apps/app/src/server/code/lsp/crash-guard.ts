const SOON_MS = 60_000;
const WITHIN_MS = 5 * 60_000;
const TIMES = 3;

export const createCrashGuard = () => {
  const exits = new Map<string, number[]>();

  const recent = (key: string) =>
    (exits.get(key) ?? []).filter((at) => Date.now() - at < WITHIN_MS);

  return {
    exited: (key: string, startedAt: number) => {
      if (Date.now() - startedAt < SOON_MS) exits.set(key, [...recent(key), Date.now()]);
    },
    keepsStopping: (key: string) => recent(key).length >= TIMES,
  };
};
