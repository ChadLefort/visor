import { timingSafeEqual } from 'node:crypto';

// Fresh key per start so a restart retires every outstanding preview token.
const KEY = crypto.getRandomValues(new Uint8Array(32));
const LIFETIME_MS = 10 * 60_000;

const sign = (expires: number, subject: string) =>
  new Bun.CryptoHasher('sha256', KEY).update(`${expires}\n${subject}`).digest('base64url');

export const confirmToken = (subject: string) => {
  const expires = Date.now() + LIFETIME_MS;

  return `${expires}.${sign(expires, subject)}`;
};

export const confirms = (token: string | undefined, subject: string) => {
  const [expires, signature] = token?.split('.') ?? [];
  const at = Number(expires);

  if (!signature || !(at > Date.now())) return false;

  const expected = Buffer.from(sign(at, subject));
  const given = Buffer.from(signature);

  return expected.length === given.length && timingSafeEqual(expected, given);
};
