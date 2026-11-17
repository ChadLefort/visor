import { type HomeCalendarEvent, HomeCalendarEventSchema } from '@visor/shared/calendar-sources';
import * as z from 'zod/mini';

import type { HomeAssistantClient } from '@/server/home-assistant/client';

import type { CalendarProvider, ProviderCalendar } from './provider';
import { sourceEventTime } from './source-time';

const HomeCalendarsSchema = z.array(
  z.object({ entity_id: z.string(), name: z.optional(z.nullable(z.string())) }),
);

const HomeTimeSchema = z.object({
  dateTime: z.optional(z.string()),
  date: z.optional(z.string()),
});

const HomeEventSchema = z.object({
  summary: z.optional(z.nullable(z.string())),
  description: z.optional(z.nullable(z.string())),
  location: z.optional(z.nullable(z.string())),
  uid: z.optional(z.nullable(z.string())),
  recurrence_id: z.optional(z.nullable(z.string())),
  start: z.optional(HomeTimeSchema),
  end: z.optional(HomeTimeSchema),
});

type HomeEvent = z.infer<typeof HomeEventSchema>;

const homeEvent = (
  calendar: HomeCalendarEvent['calendar'],
  event: HomeEvent,
): HomeCalendarEvent | undefined => {
  const time = sourceEventTime(event.start, event.end);

  if (!time) return undefined;

  const start = time.kind === 'timed' ? time.start : time.startDate;
  const title = event.summary?.trim() || 'Untitled event';

  const parsed = HomeCalendarEventSchema.safeParse({
    id: [calendar.id, event.uid ?? title, event.recurrence_id ?? start].join('|').slice(0, 500),
    calendar,
    title,
    ...(event.location?.trim() ? { location: event.location.trim() } : {}),
    ...(event.description?.trim() ? { description: event.description.trim() } : {}),
    time,
  });

  return parsed.success ? parsed.data : undefined;
};

export type HomeCalendars = Pick<HomeAssistantClient, 'configured' | 'calendars' | 'events'>;

/** Home Assistant's calendars, by entity id and name. */
const homeCalendars = async (client: HomeCalendars) =>
  HomeCalendarsSchema.parse(await client.calendars()).map(({ entity_id: id, name }) => ({
    id,
    name: name?.trim() || id,
  }));

export const homeProvider = (
  client: HomeCalendars,
): CalendarProvider<ProviderCalendar, HomeCalendarEvent> => ({
  source: 'home-assistant',
  name: 'Home Assistant',
  configured: () => client.configured(),
  calendars: () => homeCalendars(client),
  events: async (calendar, start, end) =>
    z
      .array(HomeEventSchema)
      .parse(await client.events(calendar.id, start, end))
      .flatMap((event) => homeEvent(calendar, event) ?? []),
});
