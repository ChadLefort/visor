import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { createModels } from '@earendil-works/pi-ai/models';
import { createRegistry, Harness, MemoryStorage } from '@earendil-works/pi-durable';
import type { CalendarEvent, CalendarEventInput } from '@visor/shared/calendar';

import { createCalendarActions } from './actions';
import { createExternalReminders } from './external-reminders';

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

/** Visor's own events as a calendar read returns them. */
export const fixtureEvents = (): CalendarEvent[] => [
  {
    ...calendarDraft,
    id: 'event-00000000-0000-4000-8000-000000000001',
    revision: 0,
    createdAt: '2026-03-01T12:00:00.000Z',
    updatedAt: '2026-03-01T12:00:00.000Z',
  },
];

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
