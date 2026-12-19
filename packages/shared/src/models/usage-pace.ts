const MINUTE_MS = 60_000;

type PacedLimit = {
  percentage: number | null;
  windowMinutes?: number;
  resetAt: string | null;
};

export const limitFullAt = (limit: PacedLimit, now: number) => {
  const { percentage, windowMinutes, resetAt } = limit;

  if (!percentage || percentage >= 100 || !windowMinutes || !resetAt) return undefined;

  const reset = Date.parse(resetAt);
  const opened = reset - windowMinutes * MINUTE_MS;

  if (!Number.isFinite(reset) || now <= opened || now >= reset) return undefined;

  const full = opened + ((now - opened) * 100) / percentage;

  return full < reset ? full : undefined;
};
