import { expect, it } from 'bun:test';
import { createHash, randomBytes } from 'node:crypto';

import { createClaimStore, verifyPkceS256 } from './claim-store';

it('redeems issued claims once and rejects malformed, unknown, expired, and closed claims', () => {
  let currentTime = 1_000;
  const store = createClaimStore({ ttlMs: 30_000, now: () => currentTime });

  const claim = store.issue();

  expect(claim).toMatch(/^[\w-]{43}$/);
  expect(store.take('not-a-valid-claim')).toBe(false);
  expect(store.take('a'.repeat(43))).toBe(false);
  expect(store.take(claim)).toBe(true);
  // Single-use: replaying the same claim fails.
  expect(store.take(claim)).toBe(false);

  const expiring = store.issue();

  currentTime += 30_000;
  expect(store.take(expiring)).toBe(false);

  const beforeClose = store.issue();

  store.close();
  expect(store.take(beforeClose)).toBe(false);
  expect(() => store.issue()).toThrow('capacity');
});

it('enforces bounded capacity and frees slots once expired claims are pruned', () => {
  let currentTime = 10_000;
  const store = createClaimStore({ ttlMs: 5_000, maxOpen: 2, now: () => currentTime });

  const first = store.issue();
  const second = store.issue();

  expect(() => store.issue()).toThrow('capacity');

  // Taking one frees a slot immediately.
  expect(store.take(first)).toBe(true);

  const third = store.issue();

  expect(() => store.issue()).toThrow('capacity');

  // Advancing past TTL prunes stale entries and restores capacity.
  currentTime += 5_000;

  const fourth = store.issue();

  expect(store.take(second)).toBe(false);
  expect(store.take(third)).toBe(false);
  expect(store.take(fourth)).toBe(true);
});

it('binds claims to PKCE S256 challenges and rejects mismatched verifiers', () => {
  const store = createClaimStore<string>({ ttlMs: 30_000 });
  const verifier = randomBytes(32).toString('base64url');
  const challenge = createHash('sha256').update(verifier, 'ascii').digest('base64url');
  const wrongVerifier = randomBytes(32).toString('base64url');

  const claim = store.issue(challenge);

  expect(store.take(claim, (expected) => verifyPkceS256(verifier, expected))).toBe(true);
  expect(store.take(claim, (expected) => verifyPkceS256(verifier, expected))).toBe(false);

  // A wrong verifier spends the claim, so the right one can't redeem it afterwards.
  const intercepted = store.issue(challenge);

  expect(store.take(intercepted, (expected) => verifyPkceS256(wrongVerifier, expected))).toBe(
    false,
  );
  expect(store.take(intercepted, (expected) => verifyPkceS256(verifier, expected))).toBe(false);
});
