import type { CalendarRange } from '@visor/shared/calendar';
import {
  type CalendarSources,
  type HomeCalendarEvent,
  HomeCalendarEventSchema,
} from '@visor/shared/calendar-sources';
import * as z from 'zod/mini';

import type { HomeAssistantClient } from '@/server/home-assistant/client';

import { calendarRangeInstants } from './actions';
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

export type HomeRead = Pick<CalendarSources, 'home' | 'homeError'>;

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

export const failure = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** Home Assistant's calendars, by entity id and name. */
export const homeCalendars = async (client: HomeCalendars) =>
  HomeCalendarsSchema.parse(await client.calendars()).map(({ entity_id: id, name }) => ({
    id,
    name: name?.trim() || id,
  }));

// Every calendar Home Assistant has; one that fails leaves the others showing and says why.
export const readHome = async (client: HomeCalendars, range: CalendarRange): Promise<HomeRead> => {
  const { start, end } = calendarRangeInstants(range);
  let calendars: z.infer<typeof HomeCalendarsSchema>;

  try {
    calendars = HomeCalendarsSchema.parse(await client.calendars());
  } catch (error) {
    return {
      home: [],
      homeError: `Home Assistant's calendars couldn't be read: ${failure(error)}`,
    };
  }

  const reads = await Promise.allSettled(
    calendars.map(async ({ entity_id: id, name }) => {
      const calendar = { id, name: name?.trim() || id };

      const events = z
        .array(HomeEventSchema)
        .parse(await client.events(id, new Date(start), new Date(end)));

      return events.flatMap((event) => homeEvent(calendar, event) ?? []);
    }),
  );

  const failed = calendars.filter((_, index) => reads[index]?.status === 'rejected');

  return {
    home: reads.flatMap((read) => (read.status === 'fulfilled' ? read.value : [])),
    ...(failed.length
      ? {
          homeError: `Couldn't read ${failed.map(({ name, entity_id: id }) => name?.trim() || id).join(', ')} from Home Assistant.`,
        }
      : {}),
  };
};
