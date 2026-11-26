import { randomBytes } from 'node:crypto';

import { hashKey } from './key-hash';

const CLAIM_TTL_MS = 30_000;
const MAX_OPEN_CLAIMS = 32;
const CLAIM_FORMAT = /^[\w-]{43}$/;

/**
 * Short-lived single-use random claims for handing an iOS ASWebAuthenticationSession OIDC sign-in
 * back to the native app without ever putting a session cookie in a URL.
 */
export const createMobileClaims = (now: () => number = Date.now) => {
  const claims = new Map<string, number>();
  let closed = false;

  const prune = () => {
    const cutoff = now();

    for (const [id, expiresAt] of claims) {
      if (expiresAt <= cutoff) claims.delete(id);
    }
  };

  return {
    issue: () => {
      prune();

      if (closed || claims.size >= MAX_OPEN_CLAIMS)
        throw new Error('Mobile sign-in claim capacity reached.');

      const claim = randomBytes(32).toString('base64url');

      claims.set(hashKey(claim), now() + CLAIM_TTL_MS);

      return claim;
    },
    take: (claim: string) => {
      prune();

      if (closed || !CLAIM_FORMAT.test(claim)) return false;

      const id = hashKey(claim);
      const expiresAt = claims.get(id);

      claims.delete(id);

      return expiresAt !== undefined && expiresAt > now();
    },
    clear: () => claims.clear(),
    close: () => {
      closed = true;
      claims.clear();
    },
  };
};
