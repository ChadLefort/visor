import { afterEach, expect, it, vi } from 'bun:test';
import { mkdtemp, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { MemoryStorage } from '@earendil-works/pi-durable';
import { AUTH_ENDPOINTS } from '@visor/shared/auth/auth';
import { SSE_PING_MS } from '@visor/shared/streams/transport';
import { eq } from 'drizzle-orm';

import { createApiHandler } from '~/server/api/api';
import { openOwnedStore } from '~/server/database/owned-store';
import { session, sessionContext } from '~/server/database/schema';
import { createMemorySecretRows } from '~/server/database/secret-rows';
import { openApplication } from '~/server/runtime/application';
import { loadConfig } from '~/server/runtime/config.fixture';
import { createMemorySettings } from '~/server/settings/settings.fixture';

import { createLocalFixture } from './local.fixture';
import { transportHeaders } from './request-policy';
import { openProfileAuthentication } from './service';

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  vi.useRealTimers();

  for (const close of cleanups.splice(0).reverse()) await close();
});

for (const reason of ['expiry', 'revocation'] as const) {
  it(`closes local SSE after ${reason} without closing the application harness`, async () => {
    const f = await createLocalFixture();

    cleanups.push(f.close);

    const config = loadConfig({ PUBLIC_ORIGIN: f.origin });

    const app = await openApplication({
      config,
      settings: createMemorySettings(config),
      secrets: createMemorySecretRows(),
      storage: new MemoryStorage(),
    });

    const api = createApiHandler(app, config, f.auth);

    cleanups.push(async () => {
      await api.close();
      await app.close();
    });

    const login = await f.login();
    const headers = new Headers(login.headers);

    headers.set('host', new URL(f.origin).host);
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });

    const response = await api.fetch(
      new Request(`${f.origin}/api/events`, { headers }),
      '127.0.0.1',
    );

    expect(response.status).toBe(200);

    const reader = response.body?.getReader();

    if (!reader) throw new Error('Missing event stream.');

    expect((await reader.read()).done).toBe(false);

    if (reason === 'revocation') await f.auth.revokeLocalTrust(login.headers);
    else {
      const current = await f.auth.session(login.headers);

      if (!current) throw new Error('Missing local session.');

      await f.store.access.run(() =>
        f.store.db
          .update(session)
          .set({ expiresAt: new Date(Date.now() - 1000) })
          .where(eq(session.id, current.sessionId))
          .run(),
      );
    }

    vi.advanceTimersByTime(SSE_PING_MS);

    let done = false;

    for (let index = 0; index < 4 && !done; index++) done = Boolean((await reader.read()).done);

    expect(done).toBe(true);

    let closed = false;

    void app.harness.closed.then(() => {
      closed = true;
    });
    await Promise.resolve();
    expect(closed).toBe(false);
    expect(await app.dashboard()).toBeDefined();
  });
}

it('persists the real local session across a strict close/reopen and canonical ancestor aliases', async () => {
  const f = await createLocalFixture();

  cleanups.push(f.close);

  const login = await f.login();

  f.auth.close();
  await f.store.close();

  const alias = await mkdtemp(join(tmpdir(), 'visor-profile-canonical-'));

  cleanups.push(() => rm(alias, { recursive: true, force: true }));
  await symlink(f.root, join(alias, 'ancestor'));

  const store = await openOwnedStore({ database: join(alias, 'ancestor/profile/local.sqlite') });

  cleanups.push(store.close);

  const auth = await openProfileAuthentication(store, f.origin, {
    device: { ...f.device, credential: join(alias, 'ancestor/keys/device.json') },
  });

  expect(store.path).toBe(f.store.path);
  expect(await auth.session(login.headers)).toMatchObject({
    owner: f.owner,
    authSource: 'trusted-local',
  });
});

it('ends notifications and dev site sign-ins once the password changes, here or on a linked instance', async () => {
  const f = await createLocalFixture();

  cleanups.push(f.close);

  const config = loadConfig({ PUBLIC_ORIGIN: f.origin });

  const app = await openApplication({
    config,
    settings: createMemorySettings(config),
    secrets: createMemorySecretRows(),
    storage: new MemoryStorage(),
  });

  const api = createApiHandler(app, config, f.auth);
  const endSites = vi.spyOn(app.sites, 'endSessions');

  cleanups.push(async () => {
    await api.close();
    await app.close();
  });

  const { headers } = await f.login();
  const password = 'fixture-stolen-password';

  await f.auth.setPassword(headers, password);

  const subscribe = () =>
    app.push.subscribe({
      subscription: {
        endpoint: 'https://fcm.googleapis.com/fcm/send/stolen',
        keys: {
          p256dh: Buffer.alloc(65, 1).toString('base64url'),
          auth: Buffer.alloc(16, 1).toString('base64url'),
        },
      },
      origin: 'https://visor.example.com',
    });

  expect((await subscribe()).devices).toHaveLength(1);
  headers.set('host', new URL(f.origin).host);
  headers.set('content-type', 'application/json');

  const changed = await api.fetch(
    new Request(`${f.origin}${AUTH_ENDPOINTS.passwordChange}`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ currentPassword: password, newPassword: 'fixture-changed-password' }),
    }),
    '127.0.0.1',
  );

  expect(changed.status).toBe(200);
  expect(app.push.settings().devices).toEqual([]);
  expect(endSites).toHaveBeenCalled();

  endSites.mockClear();
  await subscribe();

  const { password: linked } = f.auth.linkedFields();
  const before = (await linked.read()) as { hash: string; changed: number };

  await linked.write({ ...before, changed: before.changed + 1 }, before);

  expect(app.push.settings().devices).toEqual([]);
  expect(endSites).toHaveBeenCalled();
});

it("answers this machine's sign-in on this machine only", async () => {
  const f = await createLocalFixture();

  cleanups.push(f.close);

  const config = loadConfig({ PUBLIC_ORIGIN: f.origin });

  const app = await openApplication({
    config,
    settings: createMemorySettings(config),
    secrets: createMemorySecretRows(),
    storage: new MemoryStorage(),
  });

  const api = createApiHandler(app, config, f.auth);

  cleanups.push(async () => {
    await api.close();
    await app.close();
  });

  const device = await f.login();

  await f.auth.setPassword(device.headers, 'fixture-network-password');

  const signInFrom = async (address: string) =>
    f.cookieHeaders(
      await f.auth.signIn(transportHeaders(new Headers({ origin: f.origin }), address), {
        username: f.owner.username,
        password: 'fixture-network-password',
      }),
    );

  const phone = await signInFrom('192.168.1.20');
  const browser = await signInFrom('127.0.0.1');

  const signedIn = async (headers: Headers, address: string) => {
    const sent = new Headers(headers);

    sent.set('host', new URL(f.origin).host);

    const response = await api.fetch(
      new Request(`${f.origin}/api/session`, { headers: sent }),
      address,
    );

    return ((await response.json()) as { authenticated: boolean }).authenticated;
  };

  expect(await signedIn(device.headers, '127.0.0.1')).toBe(true);
  expect(await signedIn(device.headers, '192.168.1.20')).toBe(false);
  expect(await signedIn(phone, '192.168.1.20')).toBe(true);
  expect(await signedIn(browser, '127.0.0.1')).toBe(true);
  expect(await signedIn(browser, '192.168.1.20')).toBe(false);

  const linked = f.cookieHeaders(
    await f.auth.redeemLinkedClaim(
      transportHeaders(new Headers(), '127.0.0.1'),
      f.auth.issueLinkedClaim(),
    ),
  );

  expect(await signedIn(linked, '127.0.0.1')).toBe(true);
  expect(await signedIn(linked, '192.168.1.20')).toBe(false);

  await f.store.access.run(() => f.store.db.update(sessionContext).set({ loopback: null }).run());

  expect(await signedIn(phone, '192.168.1.20')).toBe(true);
});
