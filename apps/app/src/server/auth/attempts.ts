import { json } from '~/lib/http/response.server';
import { createKeyedRateLimit } from '~/server/runtime/rate-limit';

export const createAttempts = () => createKeyedRateLimit({ limit: 10 });

export const tooManyAttempts = () =>
  json(429, { error: 'Too many attempts. Try again in a minute.' });

/** Every route that checks the owner's current password shares one count for an address. */
export const passwordAttempt = (address: string) => `password:${address}`;
