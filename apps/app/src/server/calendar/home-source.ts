import { HomeCalendarEventSchema } from '@visor/shared/calendar/calendar-sources';
import type { HomeCalendarEvent } from '@visor/shared/calendar/calendar-sources';
import * as z from 'zod/mini';

import type { HomeAssistantClient } from '~/server/home-assistant/client';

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

export const homeSource = (client: HomeCalendars) => ({
  source: 'home-assistant' as const,
  label: 'Home Assistant',
  configured: () => client.configured(),
  calendars: async () =>
    HomeCalendarsSchema.parse(await client.calendars()).map(({ entity_id: id, name }) => ({
      id,
      name: name?.trim() || id,
      writable: false,
    })),
  events: async ({ id, name }: HomeCalendarEvent['calendar'], start: Date, end: Date) =>
    z
      .array(HomeEventSchema)
      .parse(await client.events(id, start, end))
      .flatMap((event) => homeEvent({ id, name }, event) ?? []),
});
