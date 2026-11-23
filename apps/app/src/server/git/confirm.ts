import { timingSafeEqual } from 'node:crypto';

// Made fresh each start, so a restart retires every outstanding preview.
const KEY = crypto.getRandomValues(new Uint8Array(32));
const LIFETIME_MS = 10 * 60_000;

const sign = (expires: number, subject: string) =>
  new Bun.CryptoHasher('sha256', KEY).update(`${expires}\n${subject}`).digest('base64url');

/** A preview's token for an action, good while `subject`, the state it was shown, stays the same. */
export const confirmToken = (subject: string, now = Date.now()) => {
  const expires = now + LIFETIME_MS;

  return `${expires}.${sign(expires, subject)}`;
};

export const confirms = (token: string | undefined, subject: string, now = Date.now()) => {
  const [expires, signature] = token?.split('.') ?? [];
  const at = Number(expires);

  if (!signature || !(at > now)) return false;

  const expected = Buffer.from(sign(at, subject));
  const given = Buffer.from(signature);

  return expected.length === given.length && timingSafeEqual(expected, given);
};
