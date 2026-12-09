const WINDOW_MS = 60_000;
const MAX_KEYS = 10_000;

export const createKeyedRateLimit = ({
  limit,
  // oxlint-disable-next-line visor/comments -- tests swap Date.now after the limiter exists
  // Read Date.now per call rather than holding the function, so a clock swapped in later counts.
  now = () => Date.now(),
}: {
  limit: number;
  now?: () => number;
}) => {
  const taken = new Map<string, number[]>();

  const recent = (key: string, time: number) =>
    (taken.get(key) ?? []).filter((at) => at > time - WINDOW_MS);

  return {
    full: (key: string) => recent(key, now()).length >= limit,
    take: (key: string) => {
      const time = now();

      for (const [id, times] of taken) {
        if ((times.at(-1) ?? 0) <= time - WINDOW_MS) taken.delete(id);
      }

      const times = recent(key, time);

      if (times.length >= limit || (!taken.has(key) && taken.size >= MAX_KEYS)) return false;

      taken.set(key, [...times, time]);

      return true;
    },
    forget: (key: string) => {
      taken.delete(key);
    },
    clear: () => taken.clear(),
  };
};

export type RateLimit = ReturnType<typeof createKeyedRateLimit>;

export const createRateLimit = (perMinute: number, now: () => number = Date.now) => {
  const limit = createKeyedRateLimit({ limit: perMinute, now });

  return () => limit.take('');
};
