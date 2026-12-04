import * as z from 'zod/mini';

import { CalendarDateSchema, REMINDER_LABELS } from '../calendar/calendar';
import type { Reminder } from '../calendar/calendar';
import { CALENDAR_ICONS, CALENDAR_SOURCES } from '../calendar/calendar-sources';
import { FRAME_LIMITS, FrameTodoLinkSchema } from './frame';

export const FRAME_CALENDAR_MAX_DAYS = 62;

export const FRAME_CALENDAR_LIMITS = {
  calendars: 60,
  schedules: 60,
  items: 500,
  runs: 200,
  errors: 10,
} as const;

export const FRAME_CALENDAR_KINDS = ['event', 'home', 'google', 'todo', 'snoozed', 'run'] as const;

export type FrameCalendarKind = (typeof FRAME_CALENDAR_KINDS)[number];

export const FRAME_CALENDAR_VIEWS = [
  { id: 'month', label: 'Month' },
  { id: 'week', label: 'Week' },
  { id: 'agenda', label: 'Agenda' },
] as const;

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

export const FrameCalendarRangeParamsSchema = z
  .strictObject({
    start: CalendarDateSchema,
    end: CalendarDateSchema,
  })
  .check(
    z.refine(
      ({ start, end }) =>
        start < end && Date.parse(end) - Date.parse(start) <= FRAME_CALENDAR_MAX_DAYS * 86_400_000,
      {
        error: `Choose a range of 1 to ${FRAME_CALENDAR_MAX_DAYS} days, with an exclusive end date.`,
      },
    ),
  );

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

export type FrameCalendarSchedule = z.infer<typeof FrameCalendarScheduleSchema>;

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
  kind: z.enum(FRAME_CALENDAR_KINDS),
  title: text,
  day: CalendarDateSchema,
  start: z.optional(instant),
  end: z.optional(instant),
  allDay: z.optional(z.boolean()),
  continues: z.optional(z.boolean()),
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

export const FrameCalendarKindColorsSchema = z.object({
  event: hexColor,
  home: hexColor,
  google: hexColor,
  todo: hexColor,
  snoozed: hexColor,
  run: hexColor,
});

export type FrameCalendarKindColors = z.infer<typeof FrameCalendarKindColorsSchema>;

export const FrameCalendarSchema = z.object({
  start: CalendarDateSchema,
  end: CalendarDateSchema,
  timeZone: text,
  today: CalendarDateSchema,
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
