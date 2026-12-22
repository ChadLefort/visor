const AWAY_RETRY_MS = 30_000;

type AwayOptions = {
  ask: (key: string) => Promise<boolean | undefined>;
  changed: (key: string, away: boolean) => void;
};

type Away = { reason: string; timer: ReturnType<typeof setTimeout>; asking?: boolean };

/**
 * Who didn't answer, each asked again on a timer until it does. Polls answer for one that's away
 * from what's known, so they never wait on it, and the timer keeps what's known fresh whether
 * anyone polls or not, so the first poll after a quiet spell finds one that's back.
 */
export const createAwayWatch = ({ ask, changed }: AwayOptions) => {
  const away = new Map<string, Away>();

  const answered = (key: string) => {
    const entry = away.get(key);

    if (!entry) return;

    clearTimeout(entry.timer);
    away.delete(key);
    changed(key, false);
  };

  const later = (key: string) => {
    const timer = setTimeout(() => void again(key), AWAY_RETRY_MS);

    timer.unref?.();

    return timer;
  };

  const again = async (key: string) => {
    const entry = away.get(key);

    if (!entry || entry.asking) return;

    clearTimeout(entry.timer);
    entry.asking = true;

    const answer = await ask(key).catch(() => false);

    if (away.get(key) !== entry) return;

    entry.asking = false;

    if (answer === undefined) away.delete(key);
    else if (answer) answered(key);
    else entry.timer = later(key);
  };

  return {
    reason: (key: string) => away.get(key)?.reason,
    missed: (key: string, reason: string) => {
      const entry = away.get(key);

      if (entry) {
        entry.reason = reason;

        return;
      }

      away.set(key, { reason, timer: later(key) });
      changed(key, true);
    },
    answered,
    retry: (key: string) => void again(key),
    close: () => {
      for (const { timer } of away.values()) clearTimeout(timer);

      away.clear();
    },
  };
};
