import * as z from 'zod/mini';

import {
  CalendarDateSchema,
  CalendarEventSchema,
  CalendarInstantSchema,
  CalendarTimeSchema,
  MAX_EVENT_LOCATION,
  MAX_EVENT_NOTES,
  MAX_EVENT_TITLE,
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
  reminder: z.optional(ReminderSchema),
};

export const HomeCalendarEventSchema = z.strictObject(EXTERNAL_EVENT);

export type HomeCalendarEvent = z.infer<typeof HomeCalendarEventSchema>;

export const GoogleCalendarEventSchema = z.strictObject({
  ...EXTERNAL_EVENT,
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

export const ROSE_RED_SHARE = 0.55;

// The colors Visor picks from, leaving out its own kinds' blue events, yellow todos, purple wakes
// and teal agent runs, so a calendar can't pass for one. The owner can still choose any swatch.
export const PICKED_CALENDAR_COLORS = [
  'orange',
  'green',
  'cyan',
  'rose',
] as const satisfies readonly CalendarColor[];

export const hashedColor = (key: string): CalendarColor => {
  let hash = 0;

  for (const char of key) hash = (Math.imul(hash, 31) + (char.codePointAt(0) ?? 0)) >>> 0;

  return PICKED_CALENDAR_COLORS[hash % PICKED_CALENDAR_COLORS.length] ?? 'orange';
};

type ColoredCalendar = { key: string; color?: string; style?: { color?: CalendarColor } };

export const calendarColor = ({ key, color, style }: ColoredCalendar): PickedColor => {
  if (style?.color) return { named: style.color };

  return color ? { source: color } : { named: hashedColor(key) };
};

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

export const CalendarStyleSchema = z.strictObject({
  color: z.optional(z.enum(CALENDAR_COLORS)),
  icon: z.optional(z.enum(CALENDAR_ICONS)),
});

export type CalendarStyle = z.infer<typeof CalendarStyleSchema>;

export const CalendarStylesSchema = z.record(
  z.string().check(z.minLength(1), z.maxLength(600)),
  CalendarStyleSchema,
);

const SourceColorSchema = z.string().check(z.regex(/^#[0-9a-f]{6}$/i));

const PickedColorSchema = z.union([
  z.object({ named: z.enum(CALENDAR_COLORS) }),
  z.object({ source: SourceColorSchema }),
]);

export type PickedColor = z.infer<typeof PickedColorSchema>;

export const CalendarMarkSchema = z.object({
  icon: z.enum(CALENDAR_ICONS),
  color: PickedColorSchema,
});

export type CalendarMark = z.infer<typeof CalendarMarkSchema>;

export const CalendarInfoSchema = z.strictObject({
  key: z.string(),
  source: z.literal(CALENDAR_SOURCES.map((source) => source.id)),
  name: z.string(),
  writable: z.boolean(),
  hidden: z.boolean(),
  color: z.optional(SourceColorSchema),
  style: z.optional(CalendarStyleSchema),
});

export type CalendarInfo = z.infer<typeof CalendarInfoSchema>;

export const CalendarListSchema = z.object({
  calendars: z.array(CalendarInfoSchema),
  newEvents: z.string(),
  errors: z.array(z.string()),
});

export type CalendarList = z.infer<typeof CalendarListSchema>;

export const GoogleEventInputSchema = z.strictObject({
  calendar: z.string().check(z.minLength(1), z.maxLength(600)),
  title: z.string().check(z.maxLength(MAX_EVENT_TITLE), z.trim(), z.minLength(1)),
  body: z.string().check(z.maxLength(MAX_EVENT_NOTES)),
  location: z.optional(z.string().check(z.maxLength(MAX_EVENT_LOCATION))),
  time: CalendarTimeSchema,
  reminder: z.optional(ReminderSchema),
});

export type GoogleEventInput = z.infer<typeof GoogleEventInputSchema>;

export const CalendarSourcesSchema = z.object({
  events: z.array(CalendarEventSchema),
  home: z.array(HomeCalendarEventSchema),
  homeError: z.optional(z.string()),
  google: z.optional(z.array(GoogleCalendarEventSchema)),
  googleError: z.optional(z.string()),
  reminder: z.optional(ReminderSchema),
  /**
   * Home Assistant's or Google's first read is still going, so their events aren't in yet: a glance
   * that didn't wait says so, so an empty list doesn't read as a free day.
   */
  reading: z.optional(z.boolean()),
});

export type CalendarSources = z.infer<typeof CalendarSourcesSchema>;
