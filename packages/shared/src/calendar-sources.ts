import * as z from 'zod/mini';

import {
  CalendarDateSchema,
  CalendarEventSchema,
  CalendarInstantSchema,
  CalendarTimeSchema,
  ReminderSchema,
} from './calendar';

/** When another calendar's event happens: instants for a timed one, dates with an exclusive end for all-day. */
const SourceTimeSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('timed'),
    start: CalendarInstantSchema,
    end: CalendarInstantSchema,
  }),
  z.strictObject({
    kind: z.literal('all-day'),
    startDate: CalendarDateSchema,
    endDate: CalendarDateSchema,
  }),
]);

const EXTERNAL_EVENT = {
  id: z.string().check(z.minLength(1), z.maxLength(1100)),
  calendar: z.strictObject({ id: z.string(), name: z.string() }),
  title: z.string(),
  location: z.optional(z.string()),
  description: z.optional(z.string()),
  time: SourceTimeSchema,
  /** The owner's own reminder for it, kept in Visor. */
  reminder: z.optional(ReminderSchema),
};

/** An event from one of Home Assistant's calendars, read-only; Home Assistant stays its source. */
export const HomeCalendarEventSchema = z.strictObject(EXTERNAL_EVENT);

export type HomeCalendarEvent = z.infer<typeof HomeCalendarEventSchema>;

/** An event from a Google calendar the agent's account sees, read-only in Visor. */
export const GoogleCalendarEventSchema = z.strictObject({
  ...EXTERNAL_EVENT,
  /** Where it opens in Google Calendar. */
  link: z.optional(z.url({ protocol: /^https$/ })),
});

export type GoogleCalendarEvent = z.infer<typeof GoogleCalendarEventSchema>;

/**
 * Where calendars come from. `hideable` sources get one switch that hides all their calendars,
 * `styled` ones take the owner's color and icon per calendar, and `writes` says which of their
 * calendars Visor can add events to.
 */
export const CALENDAR_SOURCES = [
  { id: 'pi', name: 'Visor', hideable: false, styled: false, writes: 'all' },
  { id: 'home-assistant', name: 'Home Assistant', hideable: true, styled: true, writes: 'none' },
  { id: 'google', name: 'Google', hideable: true, styled: true, writes: 'some' },
] as const;

export type CalendarSource = (typeof CALENDAR_SOURCES)[number]['id'];

/**
 * A calendar's stable key in Settings: `pi`, or its source and own id, like `google:team@…`. A
 * whole source hides under its own name, like `google`, which covers calendars it adds later.
 */
export const calendarKey = (source: CalendarSource, id?: string) =>
  source === 'pi' ? 'pi' : `${source}:${id ?? ''}`;

export const calendarHidden = (hidden: ReadonlySet<string>, source: CalendarSource, id?: string) =>
  hidden.has(calendarKey(source, id)) || (source !== 'pi' && hidden.has(source));

/** The theme colors a calendar can take; rose mixes red and purple, since red alone reads as an error. */
export const CALENDAR_COLORS = [
  'orange',
  'green',
  'cyan',
  'rose',
  'purple',
  'blue',
  'yellow',
  'teal',
] as const;

export type CalendarColor = (typeof CALENDAR_COLORS)[number];

/** The icons a calendar can take; unset is one inferred from its name. */
export const CALENDAR_ICONS = [
  'calendar',
  'cake',
  'trash',
  'recycle',
  'party',
  'users',
  'user',
  'briefcase',
  'school',
  'trophy',
  'plane',
  'health',
  'pet',
  'receipt',
  'church',
] as const;

export type CalendarIcon = (typeof CALENDAR_ICONS)[number];

/** The owner's own color and icon for a calendar, over the ones Visor picks. */
export const CalendarStyleSchema = z.strictObject({
  color: z.optional(z.enum(CALENDAR_COLORS)),
  icon: z.optional(z.enum(CALENDAR_ICONS)),
});

export type CalendarStyle = z.infer<typeof CalendarStyleSchema>;

/** Each calendar's style by key, like `home-assistant:calendar.work`. */
export const CalendarStylesSchema = z.record(
  z.string().check(z.minLength(1), z.maxLength(600)),
  CalendarStyleSchema,
);

/** A color its own source gives it, like Google's, as #rrggbb. */
const SourceColorSchema = z.string().check(z.regex(/^#[0-9a-f]{6}$/i));

/** A calendar Visor can see, for Settings and for choosing where a new event goes. */
export const CalendarInfoSchema = z.strictObject({
  key: z.string(),
  source: z.literal(CALENDAR_SOURCES.map((source) => source.id)),
  name: z.string(),
  /** Whether Visor can add events to it: its own, and Google calendars the agent may write to. */
  writable: z.boolean(),
  /** Out of sight, by its own switch or its whole source's. */
  hidden: z.boolean(),
  color: z.optional(SourceColorSchema),
  /** The owner's choice of color and icon, from Settings. */
  style: z.optional(CalendarStyleSchema),
});

export type CalendarInfo = z.infer<typeof CalendarInfoSchema>;

/** Every calendar Visor can see, where new events go, and which sources couldn't say. */
export const CalendarListSchema = z.object({
  calendars: z.array(CalendarInfoSchema),
  newEvents: z.string(),
  errors: z.array(z.string()),
});

export type CalendarList = z.infer<typeof CalendarListSchema>;

/** A new event for one of the agent's writable Google calendars; its reminder stays in Visor. */
export const GoogleEventInputSchema = z.strictObject({
  calendar: z.string().check(z.minLength(1), z.maxLength(600)),
  title: z.string().check(z.maxLength(300), z.trim(), z.minLength(1)),
  body: z.string().check(z.maxLength(30_000)),
  location: z.optional(z.string().check(z.maxLength(1000))),
  time: CalendarTimeSchema,
  reminder: z.optional(ReminderSchema),
});

export type GoogleEventInput = z.infer<typeof GoogleEventInputSchema>;

/** Every calendar Visor shows for a range: its own events, then Home Assistant's and Google's. */
export const CalendarSourcesSchema = z.object({
  events: z.array(CalendarEventSchema),
  home: z.array(HomeCalendarEventSchema),
  /** Why some or all of Home Assistant's calendars couldn't be read, while Visor's events still show. */
  homeError: z.optional(z.string()),
  google: z.optional(z.array(GoogleCalendarEventSchema)),
  /** Why some or all of Google's calendars couldn't be read. */
  googleError: z.optional(z.string()),
  /** The owner's default reminder, for events without their own. */
  reminder: z.optional(ReminderSchema),
  /**
   * Home Assistant's or Google's first read is still going, so their events aren't in yet: a glance
   * that didn't wait says so, so an empty list doesn't read as a free day.
   */
  reading: z.optional(z.boolean()),
});

export type CalendarSources = z.infer<typeof CalendarSourcesSchema>;
