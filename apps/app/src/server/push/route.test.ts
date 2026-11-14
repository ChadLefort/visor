import { expect, it } from 'bun:test';

import type { PushPresence } from '@visor/shared/push';

import { mountRoutes } from '@/lib/http/routes.fixture';
import type { Application } from '@/server/runtime/application.ts';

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
