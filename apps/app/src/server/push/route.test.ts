import { expect, it } from 'bun:test';

import { PRESENCE_EVERY_MS, type PushPresence } from '@visor/shared/push';

import { mountRoutes } from '@/lib/http/routes.fixture';

import { createPushRoutes } from './route';

type PushService = Parameters<typeof createPushRoutes>[0];

const post = (routes: ReturnType<typeof mountRoutes>, body: unknown) =>
  routes.request('/api/push/presence', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

it('takes what an open page shows, and refuses a report it can’t read', async () => {
  const reports: PushPresence[] = [];

  const push = {
    presence: (report: PushPresence) => reports.push(report),
  } as unknown as PushService;

  const routes = mountRoutes('/api', createPushRoutes(push));

  const ok = await post(routes, {
    page: 'phone-page-1',
    conversation: 'chat-1',
    desktopFocused: false,
  });

  expect(ok.status).toBe(200);
  expect(await ok.json()).toEqual({ ok: true, everyMs: PRESENCE_EVERY_MS });
  expect(reports).toEqual([
    { page: 'phone-page-1', conversation: 'chat-1', desktopFocused: false },
  ]);

  for (const bad of [
    { page: 'x', desktopFocused: false },
    { page: 'phone-page-1' },
    { page: 'phone-page-1', desktopFocused: false, extra: 1 },
  ])
    expect((await post(routes, bad)).status).toBe(400);

  expect(reports).toHaveLength(1);
});

it('toggles iPhone notifications, takes and forgets device and Live Activity tokens, and refuses ones it can’t use', async () => {
  const calls: [string, unknown][] = [];

  const record = (name: string) => async (input?: unknown) => {
    calls.push([name, input]);

    return { publicKey: '', devices: 1, apns: true, relayUrl: 'https://visor-push.example.com' };
  };

  const push = {
    setApnsEnabled: record('enabled'),
    removeDevice: record('remove'),
    unregisterPhone: record('unregister'),
    registerPhone: async (input: unknown) => {
      calls.push(['register', input]);

      return { pushKey: 'key-for-this-phone' };
    },
    registerActivity: record('activity'),
    registerActivityStart: record('start'),
  } as unknown as PushService;

  const routes = mountRoutes('/api', createPushRoutes(push));

  const send = (path: string, body: unknown) =>
    routes.request(`/api/push/${path.startsWith('devices') ? '' : 'apns/'}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });

  const token = 'ab'.repeat(32);
  const relayCredential = 'Q'.repeat(43);

  expect((await send('enabled', { enabled: true })).status).toBe(200);
  expect((await send('enabled', { enabled: false })).status).toBe(200);
  expect((await send('enabled', { enabled: 'yes' })).status).toBe(400);

  const registered = await send('register', { token, environment: 'production', relayCredential });

  expect(registered.status).toBe(200);
  expect(await registered.json()).toEqual({ pushKey: 'key-for-this-phone' });
  expect((await send('unregister', { token })).status).toBe(200);
  expect((await send('devices/remove', { id: '0123456789abcdef' })).status).toBe(200);
  expect((await send('activity', { token, device: token })).status).toBe(200);
  expect(
    (await send('activity-start', { token, device: token, environment: 'development' })).status,
  ).toBe(200);

  for (const [path, body] of [
    ['register', { token: 'not-hex', environment: 'production', relayCredential }],
    ['register', { token, environment: 'staging', relayCredential }],
    ['register', { token: 'abc', environment: 'production', relayCredential }],
    // Without the relay's credential for it, no push to the phone would get through.
    ['register', { token, environment: 'production' }],
    ['register', { token, environment: 'production', relayCredential: 'short' }],
    ['unregister', { token: 'not-hex' }],
    ['unregister', {}],
    // A device is removed by the id Settings lists it under, never by its token.
    ['devices/remove', { id: token }],
    // A phone has one activity for all its runs, so none is named.
    ['activity', { key: 'PROJ-7', token, device: token }],
    // Without the phone's own token, it couldn't be forgotten with the phone.
    ['activity', { token }],
    ['activity-start', { token }],
    ['activity-start', { token, device: token, extra: true }],
  ] as const)
    expect((await send(path, body)).status).toBe(400);

  expect(calls).toEqual([
    ['enabled', true],
    ['enabled', false],
    ['register', { token, environment: 'production', relayCredential }],
    ['unregister', token],
    ['remove', '0123456789abcdef'],
    ['activity', { token, device: token }],
    ['start', { token, device: token, environment: 'development' }],
  ]);
});
