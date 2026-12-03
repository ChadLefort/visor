import { afterEach, expect, test } from 'bun:test';

import { CalendarEventSchema } from '@visor/shared/calendar/calendar';
import { Hono } from 'hono';

import { failure } from '~/lib/http/middleware.server';
import type { ApiEnv } from '~/lib/http/middleware.server';

import { CALENDAR_OWNER, calendarDraft, openCalendarFixture } from './calendar.fixture';
import { createCalendarRoutes } from './route';
import { createCalendarSources } from './sources';

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanups.splice(0).reverse()) await close();
});

const fixture = async () => {
  const { actions, externalReminders, close } = await openCalendarFixture();
  const auth = { signedIn: true };

  cleanups.push(close);

  const routes = new Hono<ApiEnv>()
    .onError(failure)
    .use(async (c, next) => {
      c.set('session', { owner: CALENDAR_OWNER, sessionId: 'fixture' });
      c.set('authorized', async () => auth.signedIn);
      await next();
    })
    .route(
      '/api',
      createCalendarRoutes({
        ...actions,
        setExternalReminder: externalReminders.set,
        createGoogleEvent: async () => {
          throw new Error('No Google in this fixture.');
        },
        listCalendars: async () => ({ calendars: [], newEvents: 'pi', errors: [] }),
        listCalendarSources: createCalendarSources({
          events: actions.listCalendarEvents,
          home: {
            configured: async () => false,
            calendars: async () => [],
            events: async () => [],
          },
          reminders: externalReminders.read,
        }).read,
      }),
    );

  const request = (path: string, input?: unknown) =>
    routes.request(
      `/api/calendar${path}`,
      input === undefined ? {} : { method: 'POST', body: JSON.stringify(input) },
    );

  return { request, auth };
};

test('calendar routes validate inputs, authenticate reads and mutations, and enforce revisions', async () => {
  const { request, auth } = await fixture();
  const range = '?start=2026-03-01&end=2026-04-01&timeZone=UTC';
  const todoId = 'todo-00000000-0000-4000-8000-000000000000';

  const homeReminder = { id: 'calendar.family|haircut|1', reminder: '30m', at: '2026-03-08' };

  auth.signedIn = false;
  expect((await request('/external-reminders', homeReminder)).status).toBe(401);
  expect((await request('', calendarDraft)).status).toBe(401);
  expect((await request(`/sources${range}`)).status).toBe(401);
  auth.signedIn = true;

  const created = await request('', { ...calendarDraft, links: { todoIds: [todoId] } });

  expect(created.status).toBe(201);

  const event = CalendarEventSchema.parse(await created.json());

  expect(await (await request(`/sources${range}`)).json()).toEqual({
    events: [event],
    home: [],
    google: [],
    reminder: '15m',
  });
  expect(await (await request(`/${event.id}`)).json()).toEqual(event);
  expect(await (await request('/external-reminders', homeReminder)).json()).toEqual({
    id: homeReminder.id,
    reminder: '30m',
  });
  expect((await request('/external-reminders', { ...homeReminder, reminder: 'soon' })).status).toBe(
    400,
  );
  expect(await (await request(`/todos/${todoId}`)).json()).toEqual([event]);
  expect((await request('/todos/__proto__')).status).toBe(404);
  expect((await request(`/todos/${todoId}?start=2026-01-01`)).status).toBe(400);
  expect((await request('/sources')).status).toBe(400);
  expect((await request(`/sources${range}&enabled=true`)).status).toBe(400);
  expect((await request('?enable=true', calendarDraft)).status).toBe(400);
  expect(
    (
      await request('', {
        ...calendarDraft,
        time: { ...calendarDraft.time, startDate: 'not-a-date' },
      })
    ).status,
  ).toBe(400);
  expect((await request('/event-invalid/delete', { revision: 0 })).status).toBe(404);
  expect((await request(`/${event.id}/edit`, { ...calendarDraft })).status).toBe(400);
  expect((await request(`/${event.id}/edit`, { ...calendarDraft, revision: 0 })).status).toBe(200);
  expect((await request(`/${event.id}/delete`, { revision: 0 })).status).toBe(409);
  expect(await (await request(`/todos/${todoId}`)).json()).toEqual([]);

  auth.signedIn = false;
  expect((await request(`/todos/${todoId}`)).status).toBe(401);
  expect((await request(`/${event.id}`)).status).toBe(401);
  expect((await request(`/${event.id}/edit`, { ...calendarDraft, revision: 1 })).status).toBe(401);
  expect((await request(`/${event.id}/delete`, { revision: 1 })).status).toBe(401);
  auth.signedIn = true;

  expect((await request(`/${event.id}/delete`, { revision: 1 })).status).toBe(200);
  expect(await (await request(`/sources${range}`)).json()).toEqual({
    events: [],
    home: [],
    google: [],
    reminder: '15m',
  });
});
