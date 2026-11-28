import { afterEach, expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { MemoryStorage } from '@earendil-works/pi-durable';
import type { NeedDismissal, NeedDismissalInput } from '@visor/shared/needs-you-dismissals';
import { Hono } from 'hono';

import { type ApiEnv, failure } from '~/lib/http/middleware.server';
import { createFixtureModels, openFixtureApplication } from '~/server/runtime/application.fixture';
import { loadConfig } from '~/server/runtime/config.fixture';

import { createDismissalSync } from './dismissal-sync';
import { noticeDismissals } from './need-dismissals';
import { createNoticeRoutes } from './route';

const cleanup: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
});

const openApp = async () => {
  const root = await mkdtemp(join(tmpdir(), 'visor-dismissals-'));

  const config = {
    ...loadConfig({}),
    jiraProjects: { PROJ: [root] },
    database: join(root, 'state.sqlite'),
  };

  const app = await openFixtureApplication({
    config,
    storage: new MemoryStorage(),
    modelOptions: createFixtureModels().options,
  });

  cleanup.push(async () => {
    await app.close();
    await rm(root, { recursive: true, force: true });
  });

  const http = new Hono<ApiEnv>().onError(failure).route('/api', createNoticeRoutes(app.notices));

  const send = (body: unknown) =>
    http.request('/api/needs/dismissals', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });

  return { app, send };
};

const dismissal = (fields: Partial<NeedDismissalInput> = {}): NeedDismissalInput => ({
  key: 'dismiss:pull:example/storefront#42:failing:abc',
  mode: 'dismiss',
  subject: 'pull:example/storefront#42',
  kind: 'pull',
  label: 'storefront#42',
  title: 'A fix',
  action: 'Fix checks',
  ...fields,
});

const garbageDay = dismissal({
  key: 'dismiss:event:home-assistant:calendar.home|garbage|2026-11-09:2026-11-09',
  subject: 'event:home-assistant:calendar.home|garbage',
  kind: 'event',
  label: 'All day',
  title: 'Garbage Day',
  action: 'Today',
  until: '2026-11-10T05:00:00.000Z',
});

const mute = dismissal({
  key: 'mute:jira:PROJ-5334:Move to Testing',
  mode: 'mute',
  subject: 'jira:PROJ-5334',
  kind: 'jira',
  label: 'PROJ-5334',
  action: 'Move to Testing',
});

test('dismissals save through the route, show on the dashboard and restore', async () => {
  const { app, send } = await openApp();
  const response = await send({ add: [dismissal(), mute] });

  expect(response.status).toBe(200);

  const saved = (await response.json()) as NeedDismissal[];

  expect(saved.map(({ key }) => key).toSorted()).toEqual([dismissal().key, mute.key].toSorted());
  expect(saved.every(({ at }) => !Number.isNaN(Date.parse(at)))).toBe(true);
  expect((await app.dashboard()).needDismissals).toEqual(saved);

  const restored = (await (await send({ remove: [mute.key] })).json()) as { key: string }[];

  expect(restored.map(({ key }) => key)).toEqual([dismissal().key]);
  expect((await app.dashboard()).needDismissals?.map(({ key }) => key)).toEqual([dismissal().key]);
});

test('the route rejects malformed dismissals and keeps what was there', async () => {
  const { app, send } = await openApp();

  await send({ add: [mute] });

  for (const body of [
    null,
    { add: [{ ...mute, mode: 'hide' }] },
    { add: [{ ...mute, until: 'tomorrow' }] },
    { add: [{ ...mute, key: '' }] },
    { add: [{ ...mute, secret: 'x' }] },
    { remove: 'all' },
  ])
    expect((await send(body)).status).toBe(400);

  expect((await app.dashboard()).needDismissals?.map(({ key }) => key)).toEqual([mute.key]);
});

const unlinked = {
  self: () => undefined,
  members: () => [],
  send: async () => undefined,
  linked: () => false,
};

// This instance's dismissals over its real notices document, on a clock the test sets.
const dismissalsAt = (app: Awaited<ReturnType<typeof openApp>>['app'], clock: { now: number }) =>
  createDismissalSync(noticeDismissals(app.notices), unlinked, () => clock.now);

test('a write drops lapsed dismissals and what was pruned, but never a mute by time', async () => {
  const { app } = await openApp();
  const clock = { now: Date.parse('2026-11-09T15:00:00.000Z') };
  const dismissals = dismissalsAt(app, clock);

  await dismissals.change({ add: [garbageDay, mute, dismissal()] });
  clock.now = Date.parse('2026-11-10T15:00:00.000Z');

  const next = await dismissals.change({
    add: [dismissal({ key: 'dismiss:other', subject: 'pull:other' })],
    remove: [dismissal().key],
  });

  expect(next.map(({ key }) => key).toSorted()).toEqual(['dismiss:other', mute.key].toSorted());

  clock.now = Date.parse('2027-11-10T15:00:00.000Z');

  expect((await dismissals.change({})).map(({ key }) => key)).toContain(mute.key);
});

test('dismissing the same row again replaces its dismissal', async () => {
  const { app } = await openApp();
  const clock = { now: Date.parse('2026-11-09T15:00:00.000Z') };
  const dismissals = dismissalsAt(app, clock);

  await dismissals.change({ add: [mute] });
  clock.now = Date.parse('2026-11-09T16:00:00.000Z');

  expect(await dismissals.change({ add: [{ ...mute, title: 'Renamed' }] })).toEqual([
    { ...mute, title: 'Renamed', at: '2026-11-09T16:00:00.000Z' },
  ]);
});
