import { afterEach, expect, it } from 'bun:test';

import { session } from '@/server/database/schema';

import { createAuthFixture } from './auth.fixture';
import { createLocalFixture } from './local.fixture';

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanups.splice(0).reverse()) await close();
});

it('keeps password sessions for 30 days while allowing immediate sign-out', async () => {
  const fixture = await createAuthFixture();

  cleanups.push(fixture.close);

  const response = await fixture.auth.signIn(
    new Headers({ origin: 'http://127.0.0.1:4310' }),
    fixture.credentials,
  );

  expect(response.status).toBe(200);

  const cookie = response.headers.getSetCookie().find((value) => value.includes('session_token='));

  expect(cookie).toContain('Max-Age=2592000');
  expect(cookie).toContain('HttpOnly');
  expect(cookie).toContain('SameSite=Strict');

  const stored = await fixture.store.access.run(() =>
    fixture.store.db
      .select({ createdAt: session.createdAt, expiresAt: session.expiresAt })
      .from(session)
      .get(),
  );

  if (!stored || !cookie) throw new Error('Missing password session fixture.');

  expect(stored.expiresAt.getTime() - stored.createdAt.getTime()).toBeGreaterThanOrEqual(
    2592000000 - 1000,
  );
  expect(stored.expiresAt.getTime() - stored.createdAt.getTime()).toBeLessThanOrEqual(
    2592000000 + 1000,
  );

  const headers = new Headers({ cookie: cookie.split(';')[0] });

  expect(await fixture.auth.session(headers)).not.toBeNull();
  await fixture.auth.signOut(headers);
  expect(await fixture.auth.session(headers)).toBeNull();
});

it('keeps Mac sessions for 30 days without extending launch claims or weakening revocation', async () => {
  const fixture = await createLocalFixture();

  cleanups.push(fixture.close);

  const before = Date.now();
  const claim = await fixture.auth.issuePrivateClaim();

  expect(claim.expiresAt - before).toBeLessThanOrEqual(31000);
  expect(claim.expiresAt).toBeGreaterThan(Date.now());

  const response = await fixture.auth.redeemPrivateClaim(claim.claim);

  expect(response.status).toBe(200);

  const cookie = response.headers.getSetCookie().find((value) => value.includes('session_token='));

  expect(cookie).toContain('Max-Age=2592000');
  expect(cookie).toContain('HttpOnly');
  expect(cookie).toContain('SameSite=Strict');

  const stored = await fixture.store.access.run(() =>
    fixture.store.db
      .select({ createdAt: session.createdAt, expiresAt: session.expiresAt })
      .from(session)
      .get(),
  );

  if (!stored) throw new Error('Missing Mac session fixture.');

  expect(stored.expiresAt.getTime() - stored.createdAt.getTime()).toBeGreaterThanOrEqual(
    2592000000 - 1000,
  );
  expect(stored.expiresAt.getTime() - stored.createdAt.getTime()).toBeLessThanOrEqual(
    2592000000 + 1000,
  );

  const headers = fixture.cookieHeaders(response);

  expect(await fixture.auth.session(headers)).not.toBeNull();
  await fixture.auth.revokeLocalTrust(headers);
  expect(await fixture.auth.session(headers)).toBeNull();
});
