import { expect, it } from 'bun:test';

import { PRESENCE_EVERY_MS } from '@visor/shared/notifications/push';
import type { PushPresence } from '@visor/shared/notifications/push';

import { mountRoutes } from '~/lib/http/routes.fixture';
import { transportHeaders } from '~/server/auth/request-policy';

import { createPushRoutes } from './route';
import type { NoticeListener } from './state';

type PushService = Parameters<typeof createPushRoutes>[0];

const hooks = () => ({ streams: new Set<() => void>(), authorized: async () => true });

const post = (routes: ReturnType<typeof mountRoutes>, body: unknown, address = '192.168.1.20') =>
  routes.request('/api/push/presence', {
    method: 'POST',
    headers: transportHeaders(new Headers({ 'Content-Type': 'application/json' }), address),
    body: JSON.stringify(body),
  });

it('takes what an open page shows, and refuses a report it can’t read', async () => {
  const reports: PushPresence[] = [];

  const push = {
    presence: (report: PushPresence) => reports.push(report),
  } as unknown as PushService;

  const routes = mountRoutes('/api', createPushRoutes(push, hooks));

  const ok = await post(routes, { page: 'phone-page-1', conversation: 'chat-1' });

  expect(ok.status).toBe(200);
  expect(await ok.json()).toEqual({ ok: true, everyMs: PRESENCE_EVERY_MS });
  expect(reports).toEqual([{ page: 'phone-page-1', conversation: 'chat-1' }]);

  for (const bad of [
    { page: 'x' },
    { page: 'phone-page-1', conversation: '' },
    { page: 'phone-page-1', extra: 1 },
  ]) {
    expect((await post(routes, bad)).status).toBe(400);
  }

  expect(reports).toHaveLength(1);
});

it('streams notices to a page, counting it as the desktop app only when it says so from this host', async () => {
  const listeners: NoticeListener[] = [];

  const push = {
    listen: (listener: NoticeListener) => {
      listeners.push(listener);

      return () => {};
    },
  } as unknown as PushService;

  const routes = mountRoutes('/api', createPushRoutes(push, hooks));

  const open = (query: string, address: string) =>
    routes.request(`/api/push/notices${query}`, {
      headers: transportHeaders(new Headers(), address),
    });

  const desktop = await open('?desktop=1', '127.0.0.1');

  await open('?desktop=1', '192.168.1.20');
  await open('', '127.0.0.1');

  expect(listeners.map((listener) => listener.desktop)).toEqual([true, false, false]);

  listeners[0]?.show({ title: 'Morning briefing', body: 'Replied', path: '/chat/c', tag: 'c' });

  const reader = desktop.body?.getReader();
  const chunk = new TextDecoder().decode((await reader?.read())?.value);

  expect(desktop.headers.get('content-type')).toBe('text/event-stream');
  expect(chunk).toBe(
    'event: notice\ndata: {"title":"Morning briefing","body":"Replied","path":"/chat/c","tag":"c"}\n\n',
  );
  await reader?.cancel();
});

it('keeps a quiet notices stream open in the Mac app, which hears only a named ping', async () => {
  const push = { listen: () => () => {} } as unknown as PushService;

  const routes = mountRoutes(
    '/api',
    createPushRoutes(push, () => ({ ...hooks(), heartbeat: 1 })),
  );

  const quiet = await routes.request('/api/push/notices?desktop=1');
  const reader = quiet.body?.getReader();

  expect(new TextDecoder().decode((await reader?.read())?.value)).toBe('event: ping\ndata: {}\n\n');
  await reader?.cancel();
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

  const routes = mountRoutes('/api', createPushRoutes(push, hooks));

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
    ['register', { token, environment: 'production' }],
    ['register', { token, environment: 'production', relayCredential: 'short' }],
    ['unregister', { token: 'not-hex' }],
    ['unregister', {}],
    ['devices/remove', { id: token }],
    ['activity', { key: 'PROJ-7', token, device: token }],
    ['activity', { token }],
    ['activity-start', { token }],
    ['activity-start', { token, device: token, extra: true }],
  ] as const) {
    expect((await send(path, body)).status).toBe(400);
  }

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
