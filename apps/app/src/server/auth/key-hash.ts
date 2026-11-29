import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

export const hashKey = (key: string) => createHash('sha256').update(key).digest('hex');

export const keyMatches = (expected: string, key: string) => {
  const actual = Buffer.from(hashKey(key), 'hex');
  const stored = Buffer.from(expected, 'hex');

  return stored.length === actual.length && timingSafeEqual(stored, actual);
};

export const bearerKey = (authorization: string | null) =>
  /^Bearer (\S+)$/.exec(authorization ?? '')?.[1];

export const createBearerKey = (prefix: string) => {
  const key = `${prefix}_${randomBytes(24).toString('base64url')}`;

  return { key, hash: hashKey(key) };
};

export const bearerMatches = (authorization: string | null, expected: string | undefined) => {
  const key = bearerKey(authorization);

  return Boolean(key && expected && keyMatches(expected, key));
};
