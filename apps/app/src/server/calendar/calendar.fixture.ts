import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { createModels } from '@earendil-works/pi-ai/models';
import { createRegistry, Harness, MemoryStorage } from '@earendil-works/pi-durable';
import { DEFAULT_REMINDER } from '@visor/shared/calendar/calendar';
import type { CalendarEvent, CalendarEventInput } from '@visor/shared/calendar/calendar';

import { createCalendarActions } from './actions';
import { createExternalReminders } from './external-reminders';
import type { createCalendarSources } from './sources';

export const CALENDAR_OWNER = {
  id: 'calendar-owner',
  name: 'Calendar Owner',
  username: 'calendar.owner',
};

export const calendarDraft = {
  title: 'Planning',
  body: 'Notes, not agent instructions.',
  time: { kind: 'all-day', startDate: '2026-03-08', endDate: '2026-03-09' },
} satisfies CalendarEventInput;

export const fixtureEvents = (): CalendarEvent[] => [
  {
    ...calendarDraft,
    id: 'event-00000000-0000-4000-8000-000000000001',
    revision: 0,
    createdAt: '2026-03-01T12:00:00.000Z',
    updatedAt: '2026-03-01T12:00:00.000Z',
  },
];

export const calendarSourceDefaults: Omit<
  Parameters<typeof createCalendarSources>[0],
  'events' | 'home'
> = {
  google: {
    configured: async () => false,
    client: { calendars: async () => [], events: async () => [] },
  },
  reminders: async () => ({}),
  reminder: async () => DEFAULT_REMINDER,
  hidden: async () => [],
  newEvents: async () => undefined,
  styles: async () => undefined,
};

export const openCalendarFixture = async () => {
  const context = BACKGROUND_CONTEXT;

  const harness = await Harness.open(
    new MemoryStorage(),
    { models: createModels(), registry: createRegistry() },
    context,
  );

  const root = await harness.root(context);

  const actions = createCalendarActions({
    harness: () => harness,
    root: () => root,
    owner: CALENDAR_OWNER,
    context,
    now: () => Date.parse('2026-03-01T12:00:00.000Z'),
  });

  const externalReminders = createExternalReminders({
    harness: () => harness,
    root: () => root,
    owner: CALENDAR_OWNER,
    context,
    now: () => Date.parse('2026-03-01T12:00:00.000Z'),
  });

  return { harness, root, actions, externalReminders, close: () => harness.close(context) };
};
