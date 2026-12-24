import { afterEach, expect, it } from 'bun:test';

import { deviceBinding, secrets } from '~/server/database/schema';

import { createAuthEngine } from './engine';
import { createLocalFixture } from './local.fixture';

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanups.splice(0).reverse()) await close();
});

it('keeps concurrent device, linked and password sessions bound to their own authentication', async () => {
  const f = await createLocalFixture();

  cleanups.push(f.close);

  const local = await f.login();
  const password = 'fixture-provenance-password';

  await f.auth.setPassword(local.headers, password);

  const responses = await f.store.access.run(async () => {
    const device = f.store.db.select().from(deviceBinding).get();
    const secret = f.store.db.select().from(secrets).get()?.value;

    if (!device || !secret) throw new Error('Missing fixture credentials.');

    const engine = createAuthEngine({
      store: f.store,
      origin: f.origin,
      secret,
      ownerId: f.owner.id,
      redeem: async (claim) => (claim === 'local' ? device.id : null),
      redeemLinked: (claim) => claim === 'linked',
    });

    return Promise.all([
      engine.redeemTrustedDeviceClaim('local'),
      engine.redeemTrustedDeviceClaim('local'),
      engine.redeemLinkedClaim(new Headers(), 'linked'),
      engine.signInPassword(new Headers({ origin: f.origin }), {
        username: f.owner.username,
        password,
      }),
      engine.redeemTrustedDeviceClaim('invalid'),
      engine.redeemLinkedClaim(new Headers(), 'invalid'),
    ]);
  });

  const headers = responses.map(f.cookieHeaders);

  for (const [index, source] of (
    ['trusted-local', 'trusted-local', 'password', 'password'] as const
  ).entries()) {
    expect(responses[index]?.status).toBe(200);
    expect((await f.auth.session(headers[index]))?.authSource).toBe(source);
  }

  expect(responses[4]?.status).toBe(401);
  expect(responses[5]?.status).toBe(401);
  await f.auth.revokeLocalTrust(local.headers);
  expect(await f.auth.session(headers[0])).toBeNull();
  expect(await f.auth.session(headers[1])).toBeNull();
  expect((await f.auth.session(headers[2]))?.authSource).toBe('password');
  expect((await f.auth.session(headers[3]))?.authSource).toBe('password');
});
