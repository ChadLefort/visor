import {
  CalendarDateSchema,
  REMINDER_LABELS,
  SHORT_REMINDER_LABELS,
} from '@visor/shared/calendar/calendar';
import type { Reminder } from '@visor/shared/calendar/calendar';
import type {
  CalendarColor,
  CalendarIcon,
  CalendarSource,
} from '@visor/shared/calendar/calendar-sources';
import { CalendarViewSchema } from '@visor/shared/calendar/calendar-view';
import type { CalendarView } from '@visor/shared/calendar/calendar-view';
import { PLANNED_KINDS } from '@visor/shared/calendar/planned';
import * as z from 'zod/mini';

import type { FrameToday } from './frame';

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

export const FRAME_CALENDAR_VIEWS = [
  { id: 'month', label: 'Month' },
  { id: 'week', label: 'Week' },
  { id: 'agenda', label: 'Agenda' },
] as const satisfies readonly { id: CalendarView; label: string }[];

export const frameReminderText = (reminder: Reminder) => ({
  reminder: SHORT_REMINDER_LABELS[reminder],
  reminderLabel: reminder === 'none' ? 'No reminder' : REMINDER_LABELS[reminder],
  ...(reminder === 'none' ? { reminderOff: true } : {}),
});

export const FrameCalendarParamsSchema = z.strictObject({
  view: CalendarViewSchema,
  day: CalendarDateSchema,
});

export type FrameCalendarSourceInfo = {
  key: string;
  source: CalendarSource;
  name: string;
  color: string;
  icon: CalendarIcon;
};

type FrameCalendarSchedule = {
  id: string;
  name: string;
  schedule: string;
  enabled: boolean;
};

export type FrameCalendarItem = {
  id: string;
  kind: keyof typeof FRAME_CALENDAR_KINDS;
  title: string;
  day: string;
  start?: string;
  end?: string;
  allDay?: boolean;
  continues?: boolean;
  chipTime?: string;
  color: string;
  icon?: CalendarIcon;
  calendarKey?: string;
  calendar?: string;
  location?: string;
  notes?: string;
  reminder?: string;
  reminderLabel?: string;
  reminderOff?: boolean;
  todo?: Omit<FrameToday['todos'][number], 'title'>;
  chat?: { key: string; ref?: string; readable: boolean };
  cron?: {
    id: string;
    schedule: string;
    timeZone: string;
    nextRun?: string;
    runsLabel?: string;
    runTimes?: string[];
  };
};

export type FrameCalendarKindColors = Record<keyof typeof FRAME_CALENDAR_KINDS, string>;

export type FrameCalendar = {
  start: string;
  end: string;
  timeZone: string;
  today: string;
  label: string;
  anchors: { start: string; end: string };
  showsToday: boolean;
  kindColors: FrameCalendarKindColors;
  calendars: FrameCalendarSourceInfo[];
  schedules: FrameCalendarSchedule[];
  items: FrameCalendarItem[];
  errors: string[];
  reading?: boolean;
};
