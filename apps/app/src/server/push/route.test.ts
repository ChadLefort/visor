import { expect, it } from 'bun:test';
import { generateKeyPairSync } from 'node:crypto';

import { PRESENCE_EVERY_MS, type PushPresence } from '@visor/shared/push';

import { mountRoutes } from '@/lib/http/routes.fixture';
import type { Application } from '@/server/runtime/application.ts';

import { testApnsKey } from './apns.fixture';
import { createPushRoutes } from './route';

const post = (routes: ReturnType<typeof mountRoutes>, body: unknown) =>
  routes.request('/api/push/presence', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

it('takes what an open page shows, and refuses a report it can’t read', async () => {
  const reports: PushPresence[] = [];

  const app = {
    push: { presence: (report: PushPresence) => reports.push(report) },
  } as unknown as Application;

  const routes = mountRoutes('/api', createPushRoutes(app.push));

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

it('takes the APNs key, device and Live Activity tokens, and refuses ones it can’t use', async () => {
  const calls: [string, unknown][] = [];

  const record = (name: string) => async (input?: unknown) => {
    calls.push([name, input]);

    return { publicKey: '', devices: 1, apns: true };
  };

  const push = {
    saveApnsKey: record('key'),
    removeApnsKey: record('remove'),
    registerPhone: record('register'),
    unregisterPhone: record('unregister'),
    registerActivity: record('activity'),
    registerActivityStart: record('start'),
  } as unknown as Application['push'];

  const routes = mountRoutes('/api', createPushRoutes(push));

  const send = (path: string, body: unknown) =>
    routes.request(`/api/push/apns/${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });

  const { publicKey: _public, ...key } = testApnsKey();
  const token = 'ab'.repeat(32);

  expect((await send('key', key)).status).toBe(200);

  // A key on another curve isn't one APNs signs with.
  const other = generateKeyPairSync('ec', { namedCurve: 'secp384r1' })
    .privateKey.export({ type: 'pkcs8', format: 'pem' })
    .toString();

  const refused = await send('key', { ...key, key: other });

  expect(refused.status).toBe(400);
  expect(await refused.text()).not.toContain('PRIVATE');
  expect((await send('key', { ...key, keyId: 'short' })).status).toBe(400);
  expect((await send('key/remove', {})).status).toBe(200);

  expect((await send('register', { token, environment: 'production' })).status).toBe(200);
  expect((await send('unregister', { token })).status).toBe(200);
  expect((await send('activity', { token, device: token })).status).toBe(200);
  expect(
    (await send('activity-start', { token, device: token, environment: 'development' })).status,
  ).toBe(200);

  for (const [path, body] of [
    ['register', { token: 'not-hex', environment: 'production' }],
    ['register', { token, environment: 'staging' }],
    ['register', { token: 'abc', environment: 'production' }],
    // A phone has one activity for all its runs, so none is named.
    ['activity', { key: 'PROJ-7', token, device: token }],
    // Without the phone's own token, it couldn't be forgotten with the phone.
    ['activity', { token }],
    ['activity-start', { token }],
    ['activity-start', { token, device: token, extra: true }],
  ] as const)
    expect((await send(path, body)).status).toBe(400);

  expect(calls.map(([name]) => name)).toEqual([
    'key',
    'remove',
    'register',
    'unregister',
    'activity',
    'start',
  ]);
});
