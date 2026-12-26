import { randomBytes } from 'node:crypto';

import { SIGN_IN_CLAIM_MS } from '@visor/shared/auth/backend-sign-in';

import { hashKey } from '~/server/auth/key-hash';

type PrivateLaunchClaim = { claim: string; origin: string; expiresAt: number };

// oxlint-disable-next-line visor/comments -- WSL and Ubuntu each set the clock when Windows' own is wrong
// The wall clock can jump a minute between issuing and signing in, so claims age by performance.now().
export const createLaunchClaims = (origin: string) => {
  const claims = new Map<string, { deviceId: string; endsAt: number }>();
  let closed = false;

  return {
    issue: (deviceId: string): PrivateLaunchClaim => {
      for (const [id, item] of claims) if (item.endsAt <= performance.now()) claims.delete(id);

      if (closed || claims.size >= 16) throw new Error('A private local launch is not available.');

      const claim = randomBytes(48).toString('base64url');

      claims.set(hashKey(claim), { deviceId, endsAt: performance.now() + SIGN_IN_CLAIM_MS });

      return { claim, origin, expiresAt: Date.now() + SIGN_IN_CLAIM_MS };
    },
    contains: (claim: string) => {
      if (closed || !/^[A-Za-z0-9_-]{64}$/.test(claim)) return false;

      const item = claims.get(hashKey(claim));

      return Boolean(item && item.endsAt > performance.now());
    },
    consume: (claim: string) => {
      if (closed || !/^[A-Za-z0-9_-]{64}$/.test(claim)) return null;

      const id = hashKey(claim);
      const item = claims.get(id);

      claims.delete(id);

      return item && item.endsAt > performance.now() ? item.deviceId : null;
    },
    clear: () => claims.clear(),
    close: () => {
      closed = true;
      claims.clear();
    },
  };
};
