import { afterEach, expect, it, mock, spyOn } from 'bun:test';

import { MemoryStorage } from '@earendil-works/pi-durable';

import { createAuthFixture } from '~/server/auth/auth.fixture';
import { createMemorySecretRows } from '~/server/database/secret-rows';
import { openApplication } from '~/server/runtime/application';
import { loadConfig } from '~/server/runtime/config.fixture';
import { createSettingsRepository } from '~/server/settings/repository';

import { createApiHandler } from './api';

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  mock.restore();

  for (const close of cleanups.splice(0).reverse()) await close();
});

const start = async () => {
  const config = loadConfig({});
  const fixture = await createAuthFixture(config.origin);
  const settings = await createSettingsRepository(fixture.store);

  const app = await openApplication({
    config,
    settings,
    secrets: createMemorySecretRows(),
    storage: new MemoryStorage(),
  });

  const api = createApiHandler(app, config, fixture.auth);

  cleanups.push(async () => {
    await api.close();
    await app.close();
    await fixture.close();
  });

  const request = (path: string, options: RequestInit = {}, address?: string) =>
    api.fetch(
      new Request(`${config.origin}${path}`, {
        ...options,
        headers: {
          host: new URL(config.origin).host,
          origin: config.origin,
          ...Object.fromEntries(new Headers(options.headers)),
        },
      }),
      address,
    );

  return { ...fixture, app, api, request, settings };
};

it('drains running password work before shutdown resolves and rejects new requests', async () => {
  const { auth, api, request, credentials } = await start();
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();

  spyOn(auth, 'signIn').mockImplementation(async () => {
    entered.resolve();
    await release.promise;

    return Response.json({ ok: true });
  });

  const response = request('/api/auth/sign-in', {
    method: 'POST',
    body: JSON.stringify(credentials),
  });

  await entered.promise;
  let drained = false;

  const closing = api.close().then(() => {
    drained = true;
  });

  expect((await request('/api/session')).status).toBe(503);
  expect(drained).toBe(false);
  release.resolve();
  await Promise.all([response, closing]);
  expect(drained).toBe(true);
});

it('cancels and drains a stalled body reader even when its source cancellation never settles', async () => {
  const { api, request } = await start();
  const reading = Promise.withResolvers<void>();
  let cancelled = false;

  const body = new ReadableStream<Uint8Array>({
    pull: () => {
      reading.resolve();
    },
    cancel: () => {
      cancelled = true;

      return new Promise<void>(() => {});
    },
  });

  const response = request('/api/auth/sign-in', { method: 'POST', body });

  await reading.promise;
  await api.close();
  expect(cancelled).toBe(true);
  expect((await response).status).toBe(500);
});

it('keeps answering this machine and other devices while one device stalls its requests', async () => {
  const { api, request } = await start();
  const sessionFrom = (address: string) => request('/api/session', {}, address);
  let reading = 0;
  const allReading = Promise.withResolvers<void>();

  const stalled = Array.from({ length: 64 }, () =>
    request(
      '/api/auth/mobile/redeem',
      {
        method: 'POST',
        body: new ReadableStream<Uint8Array>({
          pull: () => {
            if (++reading === 64) allReading.resolve();
          },
        }),
      },
      '192.168.1.66',
    ),
  );

  await allReading.promise;
  expect((await sessionFrom('192.168.1.66')).status).toBe(503);
  expect((await sessionFrom('192.168.1.20')).status).not.toBe(503);
  expect((await sessionFrom('127.0.0.1')).status).not.toBe(503);

  await api.close();
  await Promise.all(stalled);
});

it('distinguishes internal authentication failures without leaking SDK payloads or uncertain session cookies', async () => {
  const { auth, request, credentials } = await start();

  spyOn(auth, 'signIn').mockResolvedValue(
    Response.json(
      { error: 'SQL params fixture-secret', token: 'fixture-secret' },
      { status: 500, headers: { 'Set-Cookie': 'visor.session_token=fixture-secret' } },
    ),
  );

  const response = await request('/api/auth/sign-in', {
    method: 'POST',
    body: JSON.stringify(credentials),
  });

  expect(response.status).toBe(500);
  expect(await response.text()).not.toContain('fixture-secret');
  expect(response.headers.getSetCookie()).toEqual([]);
});

it('does not expose SQL, credential parameters, or arbitrary internal diagnostics', async () => {
  const { auth, request } = await start();

  spyOn(auth, 'session').mockRejectedValue(
    new Error(
      'SELECT token FROM durable_auth_session params: fixture-secret-token fixture-password-hash',
    ),
  );

  const response = await request('/api/session');

  expect(response.status).toBe(500);
  expect(await response.json()).toEqual({
    error: 'The request could not be completed. Check the local service and try again.',
  });
});

it('classifies malformed settings as client errors without echoing supplied secrets or saving a partial value', async () => {
  const { request, credentials, settings } = await start();

  const login = await request('/api/auth/sign-in', {
    method: 'POST',
    body: JSON.stringify(credentials),
  });

  const cookie = login.headers.getSetCookie()[0]?.split(';')[0] ?? '';
  const original = await settings.read();

  for (const patch of [
    { origin: 'http://fixture-user:fixture-secret@example.invalid' },
    { workflowDefaultMode: 'unsupported' },
    { workspaceTools: true },
    { password: 'fixture-secret' },
  ]) {
    const response = await request('/api/settings', {
      method: 'PUT',
      headers: { cookie },
      body: JSON.stringify({
        revision: original.revision,
        settings: { ...original.settings, ...patch },
      }),
    });

    expect(response.status).toBe(400);
    expect(await response.text()).not.toContain('fixture-secret');
  }

  expect(await settings.read()).toEqual(original);
});

it('never replays an admitted application action after an unexpected partial failure', async () => {
  const { request, app, credentials } = await start();

  const login = await request('/api/auth/sign-in', {
    method: 'POST',
    body: JSON.stringify(credentials),
  });

  const cookie = login.headers.getSetCookie()[0]?.split(';')[0];

  const message = spyOn(app.conversations, 'message').mockRejectedValue(
    new Error('fixture operation admitted before an uncertain failure'),
  );

  const response = await request('/api/tickets/PROJ-1/messages', {
    method: 'POST',
    headers: { cookie: cookie ?? '' },
    body: JSON.stringify({
      content: 'Fixture',
      whenBusy: 'followUp',
      requestId: 'fixture-once-only',
    }),
  });

  expect(response.status).toBe(500);
  expect(message).toHaveBeenCalledTimes(1);
  expect(await response.text()).not.toContain('uncertain failure');
});

it('answers HEAD as no route, so a read never runs for it', async () => {
  const { app, request, credentials } = await start();
  const dashboard = spyOn(app, 'dashboard');

  expect((await request('/api/session', { method: 'HEAD' })).status).toBe(401);

  const login = await request('/api/auth/sign-in', {
    method: 'POST',
    body: JSON.stringify(credentials),
  });

  const cookie = login.headers.getSetCookie()[0]?.split(';')[0] ?? '';
  const head = await request('/api/dashboard', { method: 'HEAD', headers: { cookie } });

  expect(head.status).toBe(404);
  expect(dashboard).not.toHaveBeenCalled();
});
