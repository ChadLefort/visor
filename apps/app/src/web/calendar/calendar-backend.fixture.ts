import {
  CalendarEventEditSchema,
  CalendarEventInputSchema,
  CalendarRangeSchema,
  ExternalReminderSchema,
} from '@visor/shared/calendar/calendar';
import type { Reminder } from '@visor/shared/calendar/calendar';
import { GoogleEventInputSchema } from '@visor/shared/calendar/calendar-sources';
import type { Dashboard } from '@visor/shared/home/dashboard';

import { plannedItems } from '~/server/calendar/planned';

import {
  fixtureCronDashboard,
  fixtureDashboard,
  fixtureEvent,
  fixtureGoogleEvents,
  fixtureHomeEvents,
} from './event.fixture';

export type CalendarBackendOptions = {
  failRead?: boolean;
  failSave?: boolean;
  busy?: boolean;
  adjacentEvent?: boolean;
  home?: boolean;
  birthdays?: boolean;
  google?: boolean;
  crons?: boolean;
  reminder?: Reminder;
  held?: Promise<void>;
};

const BIRTHDAYS_CALENDAR = {
  key: 'home-assistant:calendar.birthdays',
  source: 'home-assistant',
  name: 'Birthdays',
  writable: false,
  hidden: false,
  style: { color: 'green' },
};

const BIRTHDAY = {
  id: 'calendar.birthdays|sam|2030-04-16',
  calendar: { id: 'calendar.birthdays', name: 'Birthdays' },
  title: "Sam's birthday",
  time: { kind: 'all-day', startDate: '2030-04-16', endDate: '2030-04-17' },
};

export const HOME_CALENDAR = {
  key: 'home-assistant:calendar.family',
  source: 'home-assistant',
  name: 'Family',
  writable: false,
  hidden: false,
};

const GOOGLE_CALENDARS = {
  calendars: [
    { key: 'pi', source: 'pi', name: 'Visor', writable: true, hidden: false },
    {
      key: 'google:agent@example.com',
      source: 'google',
      name: 'Agent',
      writable: true,
      hidden: false,
    },
    {
      key: 'google:owner@example.com',
      source: 'google',
      name: 'Chell',
      writable: false,
      hidden: false,
      color: '#f691b2',
    },
  ],
  newEvents: 'pi',
  errors: [],
};

const saveExternalReminder = async (
  request: Request,
  saved: unknown[],
  reminders: Record<string, string>,
) => {
  const input = ExternalReminderSchema.parse(await request.json());

  saved.push(input);

  if (input.reminder) reminders[input.id] = input.reminder;
  else delete reminders[input.id];

  return Response.json({ id: input.id, reminder: input.reminder });
};

export const calendarBackend = (options: CalendarBackendOptions = {}) => {
  let reads = 0;
  let current = fixtureEvent;
  const saved: unknown[] = [];
  const crons: unknown[] = [];
  const chats: unknown[] = [];
  const externalReminders: Record<string, string> = {};
  let planning: Dashboard = options.crons ? fixtureCronDashboard : fixtureDashboard;

  const events = options.busy
    ? Array.from({ length: 8 }, (_, index) => ({
        ...fixtureEvent,
        id: index
          ? `event-11111111-1111-4111-8111-${String(index).padStart(12, '0')}`
          : fixtureEvent.id,
        title: index ? `Busy review ${index}` : fixtureEvent.title,
      }))
    : [fixtureEvent];

  if (options.adjacentEvent) {
    events.push({
      ...fixtureEvent,
      id: 'event-55555555-5555-4555-8555-555555555555',
      title: 'Single review',
      time: { kind: 'all-day', startDate: '2030-04-16', endDate: '2030-04-17' },
    });
  }

  const handleRequest = async (request: Request) => {
    const url = new URL(request.url);
    const path = url.pathname;

    if (path === '/api/dashboard') return Response.json(fixtureDashboard);

    if (path === '/api/calendar/sources' && request.method === 'GET') {
      reads += 1;
      await options.held;

      return options.failRead && reads === 1
        ? Response.json({ error: 'Fixture calendar unavailable' }, { status: 503 })
        : Response.json({
            events: events.map((event) => ({
              ...(event.id === current.id ? current : event),
              ...(options.reminder ? { reminder: options.reminder } : {}),
            })),
            home: options.home
              ? [...fixtureHomeEvents, ...(options.birthdays ? [BIRTHDAY] : [])].map((event) =>
                  externalReminders[event.id]
                    ? { ...event, reminder: externalReminders[event.id] }
                    : event,
                )
              : [],
            ...(options.home ? { homeError: "Couldn't read Work from Home Assistant." } : {}),
            reminder: '15m',
            ...(options.google ? { google: fixtureGoogleEvents } : {}),
          });
    }

    if (path === '/api/calendar/planned') {
      return Response.json(
        plannedItems(
          planning,
          CalendarRangeSchema.parse(Object.fromEntries(url.searchParams)),
          Date.now(),
        ),
      );
    }

    if (path === '/api/calendar/calendars' && (options.google || options.home)) {
      return Response.json({
        ...GOOGLE_CALENDARS,
        calendars: [
          ...GOOGLE_CALENDARS.calendars.filter(
            (calendar) => calendar.source !== 'google' || options.google,
          ),
          ...(options.home ? [HOME_CALENDAR] : []),
          ...(options.birthdays ? [BIRTHDAYS_CALENDAR] : []),
        ],
      });
    }

    if (path === '/api/calendar/google-events' && request.method === 'POST') {
      saved.push({ google: GoogleEventInputSchema.parse(await request.json()) });

      return Response.json(fixtureGoogleEvents[0], { status: 201 });
    }

    if (path === '/api/calendar/external-reminders' && request.method === 'POST') {
      return saveExternalReminder(request, saved, externalReminders);
    }

    if (path === '/api/calendar' && request.method === 'POST') {
      const input = CalendarEventInputSchema.parse(await request.json());

      saved.push(input);
      current = { ...fixtureEvent, ...input, id: 'event-44444444-4444-4444-8444-444444444444' };
      events.push(current);

      return Response.json(current);
    }

    if (path === `/api/calendar/${current.id}` && request.method === 'GET') {
      return Response.json(current);
    }

    if (path === `/api/calendar/${current.id}/edit` && request.method === 'POST') {
      const input = CalendarEventEditSchema.parse(await request.json());

      saved.push(input);

      if (input.revision !== current.revision) {
        return Response.json(
          { error: 'Event changed elsewhere. Reopen it before saving.' },
          { status: 409 },
        );
      }

      if (options.failSave && saved.length === 1) {
        return Response.json({ error: 'Fixture save conflict' }, { status: 409 });
      }

      current = { ...current, ...input, revision: input.revision + 1 };

      return Response.json(current);
    }

    if (path === '/api/chats' && request.method === 'POST') {
      chats.push(await request.json());

      return Response.json({ key: 'unexpected-chat' });
    }

    if (path === '/api/crons' && request.method === 'POST') {
      crons.push(await request.json());

      return Response.json({ id: 'cron-fixture' });
    }

    if (path.startsWith('/api/calendar/todos/')) return Response.json([]);

    if (path === '/api/models/available') return Response.json({ models: [] });

    if (path === '/api/tools') return Response.json({ cli: [] });

    return path.startsWith('/api/')
      ? Response.json({ error: 'No live services in this fixture' }, { status: 404 })
      : undefined;
  };

  return {
    handleRequest,
    saved,
    crons,
    chats,
    plan: (next: Dashboard) => {
      planning = next;
    },
    reviseEvent: () => {
      current = { ...current, title: 'Changed elsewhere', revision: current.revision + 1 };
    },
  };
};
