import * as z from 'zod/mini';

import { TimeZoneSchema } from './crons';
import { ConversationKeysSchema, MAX_LINKS, unique, WebUrlsSchema, withChat } from './links';
import { TODO_ID } from './todo-list';
import { isIsoInstant } from './wire';

/** How long before an event Visor reminds the owner, from none up to a day. */
export const REMINDERS = ['none', 'start', '5m', '10m', '15m', '30m', '1h', '2h', '1d'] as const;

export type Reminder = (typeof REMINDERS)[number];

/** The lead an event without its own gets, until the owner picks another in Settings. */
export const DEFAULT_REMINDER: Reminder = '15m';

/** Minutes before the start, or undefined for none. */
export const REMINDER_MINUTES: Record<Reminder, number | undefined> = {
  none: undefined,
  start: 0,
  '5m': 5,
  '10m': 10,
  '15m': 15,
  '30m': 30,
  '1h': 60,
  '2h': 120,
  '1d': 1440,
};

export const REMINDER_LABELS: Record<Reminder, string> = {
  none: 'None',
  start: 'At start',
  '5m': '5 min before',
  '10m': '10 min before',
  '15m': '15 min before',
  '30m': '30 min before',
  '1h': '1 hour before',
  '2h': '2 hours before',
  '1d': '1 day before',
};

export const ReminderSchema = z.enum(REMINDERS);

export const CALENDAR_EVENT_ID =
  /^event-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export const CalendarDateSchema = z.iso
  .date()
  .check(z.refine((value) => !value.startsWith('0000')));

export const CalendarInstantSchema = z
  .string()
  .check(z.regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/), z.refine(isIsoInstant));

export const CalendarTimeSchema = z.discriminatedUnion('kind', [
  z
    .strictObject({
      kind: z.literal('timed'),
      start: CalendarInstantSchema,
      end: CalendarInstantSchema,
      timeZone: TimeZoneSchema,
    })
    .check(z.refine(({ start, end }) => start < end, { error: 'End must be after start.' })),
  z
    .strictObject({
      kind: z.literal('all-day'),
      startDate: CalendarDateSchema,
      // The end date is exclusive, including for a single-day event.
      endDate: CalendarDateSchema,
    })
    .check(
      z.refine(({ startDate, endDate }) => startDate < endDate, {
        error: 'End date must be after start date.',
      }),
    ),
]);

export const CalendarLinksSchema = z.strictObject({
  todoIds: z.optional(
    z.array(z.string().check(z.regex(TODO_ID))).check(z.maxLength(MAX_LINKS), z.refine(unique)),
  ),
  conversationKeys: z.optional(ConversationKeysSchema),
  urls: z.optional(WebUrlsSchema),
});

const EVENT_FIELDS = {
  title: z.string().check(z.maxLength(300), z.trim(), z.minLength(1)),
  body: z.string().check(z.maxLength(30_000)),
  location: z.optional(z.string().check(z.maxLength(1000))),
  time: CalendarTimeSchema,
  links: z.optional(CalendarLinksSchema),
  /** Unset takes the owner's default, or the morning of for an all-day event. */
  reminder: z.optional(ReminderSchema),
};

export const CalendarEventInputSchema = z.strictObject(EVENT_FIELDS);
export const CalendarRevisionSchema = z.strictObject({ revision: z.int().check(z.gte(0)) });

export const CalendarEventEditSchema = z.strictObject({
  ...EVENT_FIELDS,
  revision: z.int().check(z.gte(0)),
});

export const CalendarEventSchema = z.strictObject({
  ...EVENT_FIELDS,
  id: z.string().check(z.regex(CALENDAR_EVENT_ID)),
  revision: z.int().check(z.gte(0)),
  createdAt: CalendarInstantSchema,
  updatedAt: CalendarInstantSchema,
});

export const CalendarRangeSchema = z
  .strictObject({
    start: CalendarDateSchema,
    end: CalendarDateSchema,
    timeZone: TimeZoneSchema,
  })
  .check(
    z.refine(
      ({ start, end }) => start < end && Date.parse(end) - Date.parse(start) <= 366 * 86_400_000,
      { error: 'Choose a range of 1 to 366 days, with an exclusive end date.' },
    ),
  );

/**
 * A reminder for a Home Assistant or Google event, which Visor keeps since it can't change theirs.
 * `at` is the event's start, so old ones can go; `null` goes back to the default.
 */
export const ExternalReminderSchema = z.strictObject({
  id: z.string().check(z.minLength(1), z.maxLength(500)),
  reminder: z.nullable(ReminderSchema),
  at: z.union([CalendarInstantSchema, CalendarDateSchema]),
});

export type ExternalReminder = z.infer<typeof ExternalReminderSchema>;

export type CalendarEvent = z.infer<typeof CalendarEventSchema>;

export type CalendarEventInput = z.infer<typeof CalendarEventInputSchema>;

export type CalendarEventEdit = z.infer<typeof CalendarEventEditSchema>;

export type CalendarRevision = z.infer<typeof CalendarRevisionSchema>;

export type CalendarRange = z.infer<typeof CalendarRangeSchema>;

/** An event as it reads now, as the body of its edit, with one chat or todo linked to it or taken off. */
export const relinkedEvent = (
  { id: _id, createdAt: _created, updatedAt: _updated, ...event }: CalendarEvent,
  field: 'conversationKeys' | 'todoIds',
  linked: string,
  set: boolean,
): CalendarEventEdit => ({
  ...event,
  links: { ...event.links, [field]: withChat(event.links?.[field], linked, set) },
});
