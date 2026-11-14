import { randomBytes } from 'node:crypto';

import { hashKey } from '@/server/auth/key-hash';

type PrivateLaunchClaim = { claim: string; origin: string; expiresAt: number };

export const createLaunchClaims = (origin: string, now: () => number = Date.now) => {
  const claims = new Map<string, { deviceId: string; expiresAt: number }>();
  let closed = false;

  return {
    issue: (deviceId: string): PrivateLaunchClaim => {
      for (const [id, item] of claims) if (item.expiresAt <= now()) claims.delete(id);

      if (closed || claims.size >= 16) throw new Error('A private local launch is not available.');

      const claim = randomBytes(48).toString('base64url');
      const expiresAt = now() + 30_000;

      claims.set(hashKey(claim), { deviceId, expiresAt });

      return { claim, origin, expiresAt };
    },
    contains: (claim: string) => {
      if (closed || !/^[A-Za-z0-9_-]{64}$/.test(claim)) return false;

      const item = claims.get(hashKey(claim));

      return Boolean(item && item.expiresAt > now());
    },
    consume: (claim: string) => {
      if (closed || !/^[A-Za-z0-9_-]{64}$/.test(claim)) return null;

      const id = hashKey(claim);
      const item = claims.get(id);

      claims.delete(id);

      return item && item.expiresAt > now() ? item.deviceId : null;
    },
    clear: () => claims.clear(),
    close: () => {
      closed = true;
      claims.clear();
    },
  };
};
