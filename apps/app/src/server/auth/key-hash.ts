import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

export const hashKey = (key: string) => createHash('sha256').update(key).digest('hex');

export const keyMatches = (expected: string, key: string) => {
  const actual = Buffer.from(hashKey(key), 'hex');
  const stored = Buffer.from(expected, 'hex');

  return stored.length === actual.length && timingSafeEqual(stored, actual);
};

export const bearerKey = (authorization: string | null) =>
  /^Bearer (\S+)$/.exec(authorization ?? '')?.[1];

/** A new key the owner pastes into another app: shown once, with only its hash kept. */
export const createBearerKey = (prefix: string) => {
  const key = `${prefix}_${randomBytes(24).toString('base64url')}`;

  return { key, hash: hashKey(key) };
};

/** Whether a request's `Authorization: Bearer` key matches the kept hash; none kept matches nothing. */
export const bearerMatches = (authorization: string | null, expected: string | undefined) => {
  const key = bearerKey(authorization);

  return Boolean(key && expected && keyMatches(expected, key));
};
