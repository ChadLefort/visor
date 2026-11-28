import { json } from '@/lib/http/response.server';

/**
 * Ten tries a minute for each key, counted by the transport address a route names in it. Routes
 * that check a secret forget the key once the secret was right.
 */
export const createAttempts = () => {
  const attempts = new Map<string, { count: number; until: number }>();

  return {
    take: (key: string) => {
      const now = Date.now();

      for (const [id, attempt] of attempts) if (attempt.until <= now) attempts.delete(id);

      const attempt = attempts.get(key);

      if ((attempt && attempt.count >= 10) || (!attempt && attempts.size >= 10_000)) return false;

      attempts.set(key, { count: (attempt?.count ?? 0) + 1, until: now + 60_000 });

      return true;
    },
    forget: (key: string) => {
      attempts.delete(key);
    },
    clear: () => attempts.clear(),
  };
};

export type Attempts = ReturnType<typeof createAttempts>;

export const tooManyAttempts = () =>
  json(429, { error: 'Too many attempts. Try again in a minute.' });

/** Every route that checks the owner's current password shares one count for an address. */
export const passwordAttempt = (address: string) => `password:${address}`;
