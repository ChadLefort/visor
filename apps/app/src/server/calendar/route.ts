import {
  CALENDAR_EVENT_ID,
  CalendarRangeSchema,
  ExternalReminderSchema,
} from '@visor/shared/calendar/calendar';
import { GoogleEventInputSchema } from '@visor/shared/calendar/calendar-sources';
import { parseRequest } from '@visor/shared/responses';
import { TODO_ID } from '@visor/shared/todos/todo-list';
import { Hono } from 'hono';
import type { Context } from 'hono';
import * as z from 'zod/mini';

import {
  noQuery,
  paramOf,
  parsedBody,
  queryOf,
  requestContext,
  stillSignedIn,
} from '~/lib/http/middleware.server';
import type { ApiEnv } from '~/lib/http/middleware.server';
import { json } from '~/lib/http/response.server';

import type { CalendarActions } from './actions';
import { parseCalendarEvent, parseCalendarEventEdit, parseCalendarRevision } from './documents';
import type { ExternalReminders } from './external-reminders';
import type { GoogleEvents } from './google-events';
import { plannedItems } from './planned';
import type { Planning } from './planned';
import type { CalendarSourcesReader } from './sources';

type CalendarRouteActions = CalendarActions &
  GoogleEvents & {
    listCalendarSources: CalendarSourcesReader['read'];
    listCalendars: CalendarSourcesReader['calendars'];
    setExternalReminder: ExternalReminders['set'];
  };

const notFound = () => json(404, { error: 'Calendar endpoint not found.' });
const event = paramOf(z.object({ id: z.string().check(z.regex(CALENDAR_EVENT_ID)) }), notFound);
const todo = paramOf(z.object({ id: z.string().check(z.regex(TODO_ID)) }), notFound);
const signedIn = stillSignedIn('Sign in to manage calendar events.');
const noParameters = noQuery('Calendar actions take no query parameters.');

const caller = (c: Context<ApiEnv>) => [c.var.session.owner, requestContext(c)] as const;

export const createCalendarRoutes = (
  app: CalendarRouteActions,
  planning: (...args: ReturnType<typeof caller>) => Promise<Planning>,
) =>
  new Hono<ApiEnv>()
    .basePath('/calendar')
    .get('/sources', queryOf(CalendarRangeSchema), signedIn, async (c) =>
      c.json(await app.listCalendarSources(c.req.valid('query'), ...caller(c))),
    )
    .get('/planned', queryOf(CalendarRangeSchema), signedIn, async (c) =>
      c.json(plannedItems(await planning(...caller(c)), c.req.valid('query'), Date.now())),
    )
    .get('/calendars', noParameters, signedIn, async (c) => c.json(await app.listCalendars()))
    .post(
      '/google-events',
      noParameters,
      parsedBody((input) => parseRequest(GoogleEventInputSchema, input)),
      signedIn,
      async (c) => c.json(await app.createGoogleEvent(c.req.valid('json'), ...caller(c)), 201),
    )
    .post(
      '/external-reminders',
      noParameters,
      parsedBody((input) => parseRequest(ExternalReminderSchema, input)),
      signedIn,
      async (c) => c.json(await app.setExternalReminder(c.req.valid('json'), ...caller(c))),
    )
    .get('/todos/:id', noParameters, todo, signedIn, async (c) =>
      c.json(await app.listTodoCalendarEvents(c.req.valid('param').id, ...caller(c))),
    )
    .get('/:id', noParameters, event, signedIn, async (c) =>
      c.json(await app.getCalendarEvent(c.req.valid('param').id, ...caller(c))),
    )
    .post('/', noParameters, parsedBody(parseCalendarEvent), signedIn, async (c) =>
      c.json(await app.createCalendarEvent(c.req.valid('json'), ...caller(c)), 201),
    )
    .post(
      '/:id/edit',
      noParameters,
      event,
      parsedBody(parseCalendarEventEdit),
      signedIn,
      async (c) =>
        c.json(
          await app.editCalendarEvent(c.req.valid('param').id, c.req.valid('json'), ...caller(c)),
        ),
    )
    .post(
      '/:id/delete',
      noParameters,
      event,
      parsedBody(parseCalendarRevision),
      signedIn,
      async (c) =>
        c.json(
          await app.deleteCalendarEvent(c.req.valid('param').id, c.req.valid('json'), ...caller(c)),
        ),
    )
    .all('*', notFound);

export type CalendarApp = ReturnType<typeof createCalendarRoutes>;
