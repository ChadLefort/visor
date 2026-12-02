import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

import { hashKey } from './key-hash';

const CLAIM_FORMAT = /^[\w-]{43}$/;

type ClaimStoreOptions = {
  ttlMs: number;
  maxOpen?: number;
  now?: () => number;
};

export const verifyPkceS256 = (codeVerifier: string, expectedChallenge: string): boolean => {
  const actual = Buffer.from(
    createHash('sha256').update(codeVerifier, 'ascii').digest('base64url'),
  );

  const expected = Buffer.from(expectedChallenge);

  return actual.length === expected.length && timingSafeEqual(actual, expected);
};

export const createClaimStore = <T = void>({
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
    issue: (payload: T): string => {
      prune();

      if (closed || claims.size >= maxOpen) {
        throw new Error('Sign-in claim capacity reached.');
      }

      const claim = randomBytes(32).toString('base64url');

      claims.set(hashKey(claim), { expiresAt: now() + ttlMs, payload });

      return claim;
    },
    take: (claim: string, verify?: (payload: T) => boolean): { payload: T } | null => {
      prune();

      if (closed || !CLAIM_FORMAT.test(claim)) return null;

      const id = hashKey(claim);
      const entry = claims.get(id);

      // Any redemption attempt spends the claim, like an OAuth authorization code.
      claims.delete(id);

      if (!entry || entry.expiresAt <= now() || (verify && !verify(entry.payload))) return null;

      return { payload: entry.payload };
    },
    drop: (matches: (payload: T) => boolean = () => true) => {
      for (const [id, entry] of claims) {
        if (matches(entry.payload)) claims.delete(id);
      }
    },
    close: () => {
      closed = true;
      claims.clear();
    },
  };
};
