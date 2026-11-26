import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

import { hashKey } from './key-hash';

const CLAIM_FORMAT = /^[\w-]{43}$/;

type ClaimStoreOptions = {
  ttlMs: number;
  maxOpen?: number;
  now?: () => number;
};

/** Verifies an RFC 7636 S256 PKCE verifier against its stored challenge in constant time. */
export const verifyPkceS256 = (codeVerifier: string, expectedChallenge: string): boolean => {
  const actual = Buffer.from(
    createHash('sha256').update(codeVerifier, 'ascii').digest('base64url'),
  );

  const expected = Buffer.from(expectedChallenge);

  return actual.length === expected.length && timingSafeEqual(actual, expected);
};

/**
 * Bounded single-use random claim store for short-lived handoffs (linked-instance sign-in and
 * PKCE-bound mobile OIDC claims).
 */
export const createClaimStore = <T = undefined>({
  ttlMs,
  maxOpen = 32,
  now = Date.now,
}: ClaimStoreOptions) => {
  const claims = new Map<string, { expiresAt: number; payload: T }>();
  let closed = false;

  const prune = () => {
    const cutoff = now();

    for (const [id, entry] of claims) {
      if (entry.expiresAt <= cutoff) claims.delete(id);
    }
  };

  return {
    issue: (...args: T extends undefined ? [] : [payload: T]): string => {
      prune();

      if (closed || claims.size >= maxOpen) {
        throw new Error('Sign-in claim capacity reached.');
      }

      const claim = randomBytes(32).toString('base64url');

      claims.set(hashKey(claim), { expiresAt: now() + ttlMs, payload: args[0] as T });

      return claim;
    },
    take: (claim: string, verify?: (payload: T) => boolean): boolean => {
      prune();

      if (closed || !CLAIM_FORMAT.test(claim)) return false;

      const id = hashKey(claim);
      const entry = claims.get(id);

      // Any redemption attempt spends the claim, like an OAuth authorization code.
      claims.delete(id);

      if (!entry || entry.expiresAt <= now()) return false;

      return !verify || verify(entry.payload);
    },
    close: () => {
      closed = true;
      claims.clear();
    },
  };
};
