import type { GoogleCalendarEvent, GoogleEventInput } from '@visor/shared/calendar-sources';
import * as z from 'zod/mini';

import { sourceEventTime } from '~/server/calendar/source-time';

import type { GwsRunner } from './gws';

// Google's answers through gws, read leniently: unknown fields are ignored.
const CalendarListSchema = z.object({
  items: z.optional(
    z.array(
      z.object({
        id: z.string(),
        summary: z.optional(z.string()),
        summaryOverride: z.optional(z.string()),
        accessRole: z.optional(z.string()),
        primary: z.optional(z.boolean()),
        backgroundColor: z.optional(z.string()),
      }),
    ),
  ),
});

const GoogleTimeSchema = z.object({
  dateTime: z.optional(z.string()),
  date: z.optional(z.string()),
  timeZone: z.optional(z.string()),
});

const GoogleEventSchema = z.object({
  id: z.string(),
  status: z.optional(z.string()),
  summary: z.optional(z.string()),
  description: z.optional(z.string()),
  location: z.optional(z.string()),
  htmlLink: z.optional(z.string()),
  start: z.optional(GoogleTimeSchema),
  end: z.optional(GoogleTimeSchema),
});

const EventListSchema = z.object({ items: z.optional(z.array(GoogleEventSchema)) });

/** One of the agent account's calendars: its own, or one shared with it, like the owner's. */
export type GoogleCalendar = { id: string; name: string; writable: boolean; color?: string };

const json = (output: string) => {
  try {
    return JSON.parse(output) as unknown;
  } catch {
    throw new Error('gws answered with something other than JSON.');
  }
};

/** An event's id in Visor, for its reminder and the page that opens it. */
export const googleEventId = (calendar: string, event: string) => `google:${calendar}|${event}`;

const googleEvent = (
  calendar: GoogleCalendar,
  event: z.infer<typeof GoogleEventSchema>,
): GoogleCalendarEvent | undefined => {
  const time = sourceEventTime(event.start, event.end);

  if (!time || event.status === 'cancelled') return undefined;

  return {
    id: googleEventId(calendar.id, event.id),
    calendar: { id: calendar.id, name: calendar.name },
    title: event.summary?.trim() || 'Untitled event',
    ...(event.location?.trim() ? { location: event.location.trim() } : {}),
    ...(event.description?.trim() ? { description: event.description.trim() } : {}),
    ...(event.htmlLink?.startsWith('https://') ? { link: event.htmlLink } : {}),
    time,
  };
};

// Google's own shapes: a timed event in its time zone, an all-day one with an exclusive end.
const insertBody = ({ title, body, location, time }: GoogleEventInput) => ({
  summary: title,
  ...(body ? { description: body } : {}),
  ...(location ? { location } : {}),
  ...(time.kind === 'timed'
    ? {
        start: { dateTime: time.start, timeZone: time.timeZone },
        end: { dateTime: time.end, timeZone: time.timeZone },
      }
    : { start: { date: time.startDate }, end: { date: time.endDate } }),
});

const params = (value: object) => ['--params', JSON.stringify(value)];

/** The agent's Google calendars through gws: which it sees, their events, and adding one. */
export const createGoogleCalendar = (gws: GwsRunner) => ({
  calendars: async (): Promise<GoogleCalendar[]> =>
    (
      CalendarListSchema.parse(
        json(await gws(['calendar', 'calendarList', 'list', ...params({ maxResults: 250 })])),
      ).items ?? []
    ).map((item) => ({
      id: item.id,
      name: item.summaryOverride?.trim() || item.summary?.trim() || item.id,
      writable: item.accessRole === 'owner' || item.accessRole === 'writer',
      // Google's color for it, kept only as #rrggbb.
      ...(item.backgroundColor && /^#[0-9a-f]{6}$/i.test(item.backgroundColor)
        ? { color: item.backgroundColor.toLowerCase() }
        : {}),
    })),
  events: async (calendar: GoogleCalendar, start: Date, end: Date) =>
    (
      EventListSchema.parse(
        json(
          await gws([
            'calendar',
            'events',
            'list',
            ...params({
              calendarId: calendar.id,
              timeMin: start.toISOString(),
              timeMax: end.toISOString(),
              singleEvents: true,
              orderBy: 'startTime',
              maxResults: 2500,
            }),
          ]),
        ),
      ).items ?? []
    ).flatMap((event) => googleEvent(calendar, event) ?? []),
  /** Adds an event under the id Visor chose for it, from Google's base32hex alphabet. */
  insert: async (calendar: GoogleCalendar, input: GoogleEventInput, id: string) => {
    const created = GoogleEventSchema.parse(
      json(
        await gws([
          'calendar',
          'events',
          'insert',
          ...params({ calendarId: calendar.id }),
          '--json',
          JSON.stringify({ ...insertBody(input), id }),
        ]),
      ),
    );

    return googleEvent(calendar, created);
  },
});

export type GoogleCalendarClient = ReturnType<typeof createGoogleCalendar>;
