import * as z from 'zod/mini';

import { CalendarDateSchema, REMINDER_LABELS } from '../calendar/calendar';
import type { Reminder } from '../calendar/calendar';
import { CALENDAR_ICONS, CALENDAR_SOURCES } from '../calendar/calendar-sources';
import type { CalendarColor } from '../calendar/calendar-sources';
import { CalendarViewSchema } from '../calendar/calendar-view';
import type { CalendarView } from '../calendar/calendar-view';
import { PLANNED_KINDS } from '../calendar/planned';
import { objectKeys } from '../object-keys';
import { FRAME_LIMITS, FrameTodoLinkSchema } from './frame';

export const FRAME_CALENDAR_LIMITS = {
  calendars: 60,
  schedules: 60,
  items: 500,
  runs: 200,
  errors: 10,
} as const;

export const FRAME_CALENDAR_KINDS = {
  event: { label: 'Event', color: 'blue' },
  home: { label: 'Home Assistant', color: 'orange' },
  google: { label: 'Google', color: 'rose' },
  ...PLANNED_KINDS,
} as const satisfies Record<string, { label: string; color: CalendarColor }>;

const kindSchema = z.enum(objectKeys(FRAME_CALENDAR_KINDS));

export const FRAME_CALENDAR_VIEWS = [
  { id: 'month', label: 'Month' },
  { id: 'week', label: 'Week' },
  { id: 'agenda', label: 'Agenda' },
] as const satisfies readonly { id: CalendarView; label: string }[];

export const SHORT_REMINDER_LABELS: Record<Reminder, string> = {
  none: 'Off',
  start: 'Start',
  '5m': '5m',
  '10m': '10m',
  '15m': '15m',
  '30m': '30m',
  '1h': '1h',
  '2h': '2h',
  '1d': '1d',
};

export const frameReminderText = (reminder: Reminder) => ({
  reminder: SHORT_REMINDER_LABELS[reminder],
  reminderLabel: reminder === 'none' ? 'No reminder' : REMINDER_LABELS[reminder],
  ...(reminder === 'none' ? { reminderOff: true } : {}),
});

export const FrameCalendarParamsSchema = z.strictObject({
  view: CalendarViewSchema,
  day: CalendarDateSchema,
});

const text = z.string().check(z.maxLength(FRAME_LIMITS.title));
const notes = z.string().check(z.maxLength(FRAME_LIMITS.notes));
const id = z.string().check(z.minLength(1), z.maxLength(640));
const instant = z.string().check(z.maxLength(40));
const hexColor = z.string().check(z.regex(/^#[\da-f]{6}$/i));
const calendarIcon = z.enum(CALENDAR_ICONS);

export const FrameCalendarSourceInfoSchema = z.object({
  key: id,
  source: z.literal(CALENDAR_SOURCES.map((source) => source.id)),
  name: text,
  color: hexColor,
  icon: calendarIcon,
});

export type FrameCalendarSourceInfo = z.infer<typeof FrameCalendarSourceInfoSchema>;

export const FrameCalendarScheduleSchema = z.object({
  id,
  name: text,
  schedule: text,
  enabled: z.boolean(),
});

export const FrameCalendarTodoSchema = z.object({
  id,
  due: z.optional(CalendarDateSchema),
  overdue: z.boolean(),
  done: z.boolean(),
  repeats: z.optional(z.boolean()),
  notes: z.optional(notes),
  links: z.optional(z.array(FrameTodoLinkSchema).check(z.maxLength(6))),
});

export const FrameCalendarChatSchema = z.object({
  key: id,
  ref: z.optional(text),
  readable: z.boolean(),
});

export const FrameCalendarCronSchema = z.object({
  id,
  schedule: text,
  timeZone: text,
  nextRun: z.optional(instant),
  runsLabel: z.optional(text),
  runTimes: z.optional(z.array(instant).check(z.maxLength(FRAME_CALENDAR_LIMITS.runs))),
});

export const FrameCalendarItemSchema = z.object({
  id,
  kind: kindSchema,
  title: text,
  day: CalendarDateSchema,
  start: z.optional(instant),
  end: z.optional(instant),
  allDay: z.optional(z.boolean()),
  continues: z.optional(z.boolean()),
  chipTime: z.optional(text),
  color: hexColor,
  icon: z.optional(calendarIcon),
  calendarKey: z.optional(id),
  calendar: z.optional(text),
  location: z.optional(text),
  notes: z.optional(notes),
  reminder: z.optional(text),
  reminderLabel: z.optional(text),
  reminderOff: z.optional(z.boolean()),
  todo: z.optional(FrameCalendarTodoSchema),
  chat: z.optional(FrameCalendarChatSchema),
  cron: z.optional(FrameCalendarCronSchema),
});

export type FrameCalendarItem = z.infer<typeof FrameCalendarItemSchema>;

export const FrameCalendarKindColorsSchema = z.record(kindSchema, hexColor);

export type FrameCalendarKindColors = z.infer<typeof FrameCalendarKindColorsSchema>;

export const FrameCalendarSchema = z.object({
  start: CalendarDateSchema,
  end: CalendarDateSchema,
  timeZone: text,
  today: CalendarDateSchema,
  label: text,
  anchors: z.object({ start: CalendarDateSchema, end: CalendarDateSchema }),
  showsToday: z.boolean(),
  kindColors: FrameCalendarKindColorsSchema,
  calendars: z
    .array(FrameCalendarSourceInfoSchema)
    .check(z.maxLength(FRAME_CALENDAR_LIMITS.calendars)),
  schedules: z
    .array(FrameCalendarScheduleSchema)
    .check(z.maxLength(FRAME_CALENDAR_LIMITS.schedules)),
  items: z.array(FrameCalendarItemSchema).check(z.maxLength(FRAME_CALENDAR_LIMITS.items)),
  errors: z.array(text).check(z.maxLength(FRAME_CALENDAR_LIMITS.errors)),
  reading: z.optional(z.boolean()),
});

export type FrameCalendar = z.infer<typeof FrameCalendarSchema>;
