/** How long one that didn't answer waits before it's asked again, whether anyone polls or not. */
export const AWAY_RETRY_MS = 30_000;

type AwayOptions = {
  /** Asks one again: whether it answered, or undefined once it's no longer one to ask about. */
  ask: (key: string) => Promise<boolean | undefined>;
  /** It went away, or came back. */
  changed: (key: string, away: boolean) => void;
};

type Away = { reason: string; timer: ReturnType<typeof setTimeout> };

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
    const timer = setTimeout(async () => {
      const answer = await ask(key).catch(() => false);
      const entry = away.get(key);

      // Answered meanwhile by a live ask, or closed.
      if (!entry || entry.timer !== timer) return;

      if (answer === undefined) away.delete(key);
      else if (answer) answered(key);
      else entry.timer = later(key);
    }, AWAY_RETRY_MS);

    timer.unref?.();

    return timer;
  };

  return {
    /** Why it's away, while it is. */
    reason: (key: string) => away.get(key)?.reason,
    /** It didn't answer just now. */
    missed: (key: string, reason: string) => {
      const entry = away.get(key);

      if (entry) {
        entry.reason = reason;

        return;
      }

      away.set(key, { reason, timer: later(key) });
      changed(key, true);
    },
    /** It answered just now. */
    answered,
    close: () => {
      for (const { timer } of away.values()) clearTimeout(timer);

      away.clear();
    },
  };
};
