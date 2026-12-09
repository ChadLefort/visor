import { afterEach, expect, it, setSystemTime } from 'bun:test';
import { createHash, randomBytes } from 'node:crypto';

import { createClaimStore, verifyPkceS256 } from './claim-store';

afterEach(() => {
  setSystemTime();
});

it('redeems issued claims once and rejects malformed, unknown, expired, and closed claims', () => {
  setSystemTime(1000);

  const store = createClaimStore({ ttlMs: 30_000 });

  const claim = store.issue();

  expect(claim).toMatch(/^[\w-]{43}$/);
  expect(store.take('not-a-valid-claim')).toBeNull();
  expect(store.take('a'.repeat(43))).toBeNull();
  expect(store.take(claim)).toEqual({ payload: undefined });
  expect(store.take(claim)).toBeNull();

  const expiring = store.issue();

  setSystemTime(31_000);
  expect(store.take(expiring)).toBeNull();

  const beforeClose = store.issue();

  store.close();
  expect(store.take(beforeClose)).toBeNull();
  expect(() => store.issue()).toThrow('capacity');
});

it('enforces bounded capacity and frees slots once expired claims are pruned', () => {
  setSystemTime(10_000);

  const store = createClaimStore({ ttlMs: 5000 });
  const first = store.issue();
  const second = store.issue();

  for (let index = 2; index < 32; index++) store.issue();

  expect(() => store.issue()).toThrow('capacity');

  expect(store.take(first)).toEqual({ payload: undefined });

  const third = store.issue();

  expect(() => store.issue()).toThrow('capacity');

  setSystemTime(15_000);

  const fourth = store.issue();

  expect(store.take(second)).toBeNull();
  expect(store.take(third)).toBeNull();
  expect(store.take(fourth)).toEqual({ payload: undefined });
});

it('drops pending claims a predicate matches and keeps issuing afterwards', () => {
  const store = createClaimStore<'oidc' | 'passkey'>({ ttlMs: 30_000 });
  const oidc = store.issue('oidc');
  const passkey = store.issue('passkey');

  store.drop((source) => source === 'passkey');

  expect(store.take(passkey)).toBeNull();
  expect(store.take(oidc)).toEqual({ payload: 'oidc' });

  const pending = store.issue('oidc');

  store.drop();

  expect(store.take(pending)).toBeNull();
  expect(store.take(store.issue('passkey'))).toEqual({ payload: 'passkey' });
});

it('binds claims to PKCE S256 challenges and rejects mismatched verifiers', () => {
  const store = createClaimStore<string>({ ttlMs: 30_000 });
  const verifier = randomBytes(32).toString('base64url');
  const challenge = createHash('sha256').update(verifier, 'ascii').digest('base64url');
  const wrongVerifier = randomBytes(32).toString('base64url');

  const claim = store.issue(challenge);

  expect(store.take(claim, (expected) => verifyPkceS256(verifier, expected))).toEqual({
    payload: challenge,
  });
  expect(store.take(claim, (expected) => verifyPkceS256(verifier, expected))).toBeNull();

  const intercepted = store.issue(challenge);

  expect(store.take(intercepted, (expected) => verifyPkceS256(wrongVerifier, expected))).toBeNull();
  expect(store.take(intercepted, (expected) => verifyPkceS256(verifier, expected))).toBeNull();
});
