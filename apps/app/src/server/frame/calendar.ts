import { parseAbsolute, parseDate, startOfMonth, toCalendarDate } from '@internationalized/date';
import type { CalendarDate } from '@internationalized/date';
import {
  DEFAULT_APPEARANCE,
  mixHex,
  readableColor,
  resolveTheme,
} from '@visor/shared/appearance/themes';
import type { Theme } from '@visor/shared/appearance/themes';
import { DEFAULT_REMINDER } from '@visor/shared/calendar/calendar';
import type { CalendarEvent, CalendarRange, Reminder } from '@visor/shared/calendar/calendar';
import { calendarMark } from '@visor/shared/calendar/calendar-icons';
import { calendarKey, ROSE_RED_SHARE } from '@visor/shared/calendar/calendar-sources';
import type {
  CalendarColor,
  CalendarInfo,
  CalendarList,
  CalendarSources,
  GoogleCalendarEvent,
  HomeCalendarEvent,
} from '@visor/shared/calendar/calendar-sources';
import {
  calendarRange,
  chipTime,
  periodLabel,
  showsDay,
} from '@visor/shared/calendar/calendar-view';
import type { CalendarView } from '@visor/shared/calendar/calendar-view';
import { PLANNED_KINDS } from '@visor/shared/calendar/planned';
import type { PlannedItem } from '@visor/shared/calendar/planned';
import { describeSchedule } from '@visor/shared/crons/cron-schedule';
import type { Cron } from '@visor/shared/crons/crons';
import { FRAME_LIMITS } from '@visor/shared/frame/frame';
import type { FrameTheme } from '@visor/shared/frame/frame';
import { FRAME_CALENDAR_LIMITS, frameReminderText } from '@visor/shared/frame/frame-calendar';
import type {
  FrameCalendar,
  FrameCalendarItem,
  FrameCalendarKindColors,
  FrameCalendarSourceInfo,
} from '@visor/shared/frame/frame-calendar';
import { conversationsOf } from '@visor/shared/home/dashboard';
import type { Dashboard } from '@visor/shared/home/dashboard';
import { dayOf } from '@visor/shared/needs-you/needs-you-calendar';
import { isChat } from '@visor/shared/types';
import type { Ticket } from '@visor/shared/types';

import { plannedItems } from '~/server/calendar/planned';
import { clip } from '~/server/chats/text';
import type { Clock } from '~/server/needs/rows';

import { frameChat, notesText, todoDetails } from './today';

export type FrameCalendarReader = {
  read: (range: CalendarRange) => Promise<CalendarSources>;
  calendars: () => Promise<CalendarList>;
};

export type FrameCalendarRequest = {
  view: CalendarView;
  date: CalendarDate;
  range: CalendarRange;
};

export const frameCalendarRequest = (
  view: CalendarView,
  day: string,
  timeZone: string,
): FrameCalendarRequest => {
  const date = parseDate(day);
  const { start, end } = calendarRange(date, view);

  return { view, date, range: { start: start.toString(), end: end.toString(), timeZone } };
};

const anchorsOf = ({ view, date, range }: FrameCalendarRequest) => {
  if (view === 'week') return { start: range.start, end: range.end };

  const start = view === 'month' ? startOfMonth(date) : date;

  return {
    start: start.toString(),
    end: start.add(view === 'month' ? { months: 1 } : { days: 1 }).toString(),
  };
};

const TITLE = FRAME_LIMITS.title;
const ID_MAX = 640;
const HEX = /^#[\da-f]{6}$/i;
const FALLBACK_THEME = resolveTheme(DEFAULT_APPEARANCE);

const hexOf = (value: string | undefined, fallback: string) =>
  value && HEX.test(value) ? value.toLowerCase() : fallback;

const colorResolver = (frameTheme: FrameTheme) => {
  const { tokens, scheme } = frameTheme;
  const fallback = FALLBACK_THEME.palette;

  const palette: Theme['palette'] = {
    ...fallback,
    bg: hexOf(tokens['bg-solid'] ?? tokens.bg, fallback.bg),
    sidebar: hexOf(tokens.sidebar ?? tokens['bg-solid'], fallback.sidebar),
    panel: hexOf(tokens.panel, fallback.panel),
    panelDark: hexOf(tokens['panel-dark'], fallback.panelDark),
    orange: hexOf(tokens.orange, fallback.orange),
    green: hexOf(tokens.green, fallback.green),
    cyan: hexOf(tokens.cyan, fallback.cyan),
    red: hexOf(tokens.red, fallback.red),
    purple: hexOf(tokens.purple, fallback.purple),
    blue: hexOf(tokens.blue, fallback.blue),
    yellow: hexOf(tokens.yellow, fallback.yellow),
    teal: hexOf(tokens.teal, fallback.teal),
  };

  const named = (color: CalendarColor) =>
    color === 'rose' ? mixHex(palette.purple, palette.red, ROSE_RED_SHARE) : palette[color];

  const surface = { scheme, palette };

  const kindColors: FrameCalendarKindColors = {
    event: named('blue'),
    home: named('orange'),
    google: named('rose'),
    todo: named(PLANNED_KINDS.todo.color),
    snoozed: named(PLANNED_KINDS.snoozed.color),
    run: named(PLANNED_KINDS.run.color),
  };

  const markOf = (calendar: Pick<CalendarInfo, 'key' | 'name' | 'color' | 'style'>) => {
    const { icon, color } = calendarMark(calendar);

    return {
      icon,
      color: 'named' in color ? named(color.named) : readableColor(color.source, surface),
    };
  };

  return { kindColors, markOf };
};

const daysInRange = (start: string, end: string) => {
  const days: CalendarDate[] = [];

  for (let day = parseDate(start); day.toString() < end; day = day.add({ days: 1 })) days.push(day);

  return days;
};

const instantDay = (at: string, zone: string) => toCalendarDate(parseAbsolute(at, zone)).toString();

const eventDays = (
  time: CalendarEvent['time'] | HomeCalendarEvent['time'],
  days: readonly CalendarDate[],
  zone: string,
) =>
  days.filter((day) =>
    time.kind === 'all-day'
      ? day.toString() >= time.startDate && day.toString() < time.endDate
      : day.toDate(zone).toISOString() < time.end &&
        day.add({ days: 1 }).toDate(zone).toISOString() > time.start,
  );

const reminderFields = (
  time: CalendarEvent['time'] | HomeCalendarEvent['time'],
  reminder: Reminder | undefined,
  fallback: Reminder,
) => {
  if (!reminder || (time.kind !== 'all-day' && reminder === fallback)) return {};

  return frameReminderText(reminder);
};

type Resolver = ReturnType<typeof colorResolver>;

const visorEventItems = (
  events: readonly CalendarEvent[],
  days: readonly CalendarDate[],
  zone: string,
  fallback: Reminder,
  color: string,
): FrameCalendarItem[] =>
  events.flatMap((event) =>
    eventDays(event.time, days, zone).map((day): FrameCalendarItem => {
      const key = day.toString();
      const { time } = event;

      return {
        id: clip(`pi:${event.id}:${key}`, ID_MAX),
        kind: 'event',
        title: clip(event.title, TITLE),
        day: key,
        ...(time.kind === 'timed'
          ? {
              start: time.start,
              end: time.end,
              ...(instantDay(time.start, zone) < key ? { continues: true } : {}),
            }
          : { allDay: true }),
        color,
        calendarKey: 'pi',
        calendar: 'Visor calendar',
        ...(event.location?.trim() ? { location: clip(event.location.trim(), TITLE) } : {}),
        ...notesText(event.body),
        ...reminderFields(event.time, event.reminder, fallback),
      };
    }),
  );

const externalEventItems = (
  source: 'home-assistant' | 'google',
  events: readonly (HomeCalendarEvent | GoogleCalendarEvent)[],
  days: readonly CalendarDate[],
  zone: string,
  fallback: Reminder,
  byKey: ReadonlyMap<string, FrameCalendarSourceInfo>,
  markOf: Resolver['markOf'],
): FrameCalendarItem[] => {
  const kind = source === 'google' ? 'google' : 'home';

  return events.flatMap((event) => {
    const key = calendarKey(source, event.calendar.id);
    const info = byKey.get(key) ?? markOf({ key, name: event.calendar.name });

    return eventDays(event.time, days, zone).map((day): FrameCalendarItem => {
      const dayKey = day.toString();
      const { time } = event;

      return {
        id: clip(`${source}:${event.id}:${dayKey}`, ID_MAX),
        kind,
        title: clip(event.title, TITLE),
        day: dayKey,
        ...(time.kind === 'timed'
          ? {
              start: time.start,
              end: time.end,
              ...(instantDay(time.start, zone) < dayKey ? { continues: true } : {}),
            }
          : { allDay: true }),
        color: info.color,
        icon: info.icon,
        calendarKey: clip(key, ID_MAX),
        calendar: clip(event.calendar.name, TITLE),
        ...(event.location?.trim() ? { location: clip(event.location.trim(), TITLE) } : {}),
        ...notesText(event.description),
        ...reminderFields(event.time, event.reminder, fallback),
      };
    });
  });
};

type PlannedContext = {
  dashboard: Dashboard;
  archived: readonly Ticket[];
  clock: Clock;
  today: string;
  kindColors: FrameCalendarKindColors;
  cronsById: ReadonlyMap<string, Cron>;
  conversationsByKey: ReadonlyMap<string, Ticket>;
};

const mapTodoItem = (
  item: Extract<PlannedItem, { kind: 'todo' }>,
  ctx: PlannedContext,
): FrameCalendarItem => {
  const raw = ctx.dashboard.todos?.find((todo) => todo.id === item.todo);

  const due = raw?.dueAt
    ? dayOf(Date.parse(raw.dueAt), raw.timeZone ?? ctx.clock.timeZone)
    : item.day;

  const details = raw ? todoDetails(raw, ctx.dashboard, ctx.archived, ctx.clock.now) : {};

  return {
    id: clip(`todo:${item.id}`, ID_MAX),
    kind: 'todo',
    title: clip(item.title, TITLE),
    day: item.day,
    start: item.at,
    color: ctx.kindColors.todo,
    todo: {
      id: clip(item.todo, ID_MAX),
      due,
      overdue: due < ctx.today,
      done: Boolean(raw?.completedAt),
      ...details,
    },
  };
};

const mapSnoozedItem = (
  item: Extract<PlannedItem, { kind: 'snoozed' }>,
  ctx: PlannedContext,
): FrameCalendarItem => {
  const ticket = ctx.conversationsByKey.get(item.chat);

  return {
    id: clip(`snoozed:${item.id}`, ID_MAX),
    kind: 'snoozed',
    title: clip(item.title, TITLE),
    day: item.day,
    start: item.at,
    color: ctx.kindColors.snoozed,
    chat: {
      key: clip(item.chat, ID_MAX),
      ...(ticket && !isChat(ticket) ? { ref: clip(ticket.key, TITLE) } : {}),
      readable: Boolean(frameChat(ctx.dashboard, ctx.clock.now, item.chat)),
    },
  };
};

const mapRunItem = (
  item: Extract<PlannedItem, { kind: 'run' }>,
  ctx: PlannedContext,
): FrameCalendarItem => {
  const cron = ctx.cronsById.get(item.cron);

  return {
    id: clip(`run:${item.id}`, ID_MAX),
    kind: 'run',
    title: clip(item.title, TITLE),
    day: item.day,
    start: item.at,
    color: ctx.kindColors.run,
    cron: {
      id: clip(item.cron, ID_MAX),
      schedule: clip(cron ? describeSchedule(cron.schedule) : 'Scheduled', TITLE),
      timeZone: clip(cron?.timeZone ?? ctx.clock.timeZone, TITLE),
      ...(cron?.nextRunAt ? { nextRun: cron.nextRunAt } : {}),
      ...(item.runs
        ? {
            runsLabel: clip(item.runs.label, TITLE),
            runTimes: item.runs.times.slice(0, FRAME_CALENDAR_LIMITS.runs),
          }
        : {}),
    },
  };
};

const mapPlanned = (items: readonly PlannedItem[], ctx: PlannedContext): FrameCalendarItem[] =>
  items.map((item) => {
    if (item.kind === 'todo') return mapTodoItem(item, ctx);

    if (item.kind === 'snoozed') return mapSnoozedItem(item, ctx);

    return mapRunItem(item, ctx);
  });

const buildCalendarInfos = (
  list: CalendarList,
  { kindColors, markOf }: Resolver,
): FrameCalendarSourceInfo[] =>
  list.calendars
    .filter((calendar) => !calendar.hidden)
    .slice(0, FRAME_CALENDAR_LIMITS.calendars)
    .map((calendar) => {
      if (calendar.source === 'pi') {
        return {
          key: calendar.key,
          source: 'pi' as const,
          name: clip(calendar.name, TITLE),
          color: kindColors.event,
          icon: 'calendar' as const,
        };
      }

      const mark = markOf(calendar);

      return {
        key: clip(calendar.key, ID_MAX),
        source: calendar.source,
        name: clip(calendar.name, TITLE),
        color: mark.color,
        icon: mark.icon,
      };
    });

const compareCalendarItems = (a: FrameCalendarItem, b: FrameCalendarItem) =>
  a.day.localeCompare(b.day) ||
  (a.start ?? '').localeCompare(b.start ?? '') ||
  a.title.localeCompare(b.title);

const collectCalendarItems = (
  sources: CalendarSources,
  days: readonly CalendarDate[],
  range: CalendarRange,
  byKey: ReadonlyMap<string, FrameCalendarSourceInfo>,
  resolver: Resolver,
  planned: readonly PlannedItem[],
  plannedCtx: PlannedContext,
) => {
  const fallback = sources.reminder ?? DEFAULT_REMINDER;
  const inRange = (item: FrameCalendarItem) => item.day >= range.start && item.day < range.end;
  const plannedMapped = mapPlanned(planned, plannedCtx).filter(inRange);

  const primary = [
    ...visorEventItems(sources.events, days, range.timeZone, fallback, resolver.kindColors.event),
    ...externalEventItems(
      'home-assistant',
      sources.home,
      days,
      range.timeZone,
      fallback,
      byKey,
      resolver.markOf,
    ),
    ...externalEventItems(
      'google',
      sources.google ?? [],
      days,
      range.timeZone,
      fallback,
      byKey,
      resolver.markOf,
    ),
    ...plannedMapped.filter((item) => item.kind !== 'run'),
  ]
    .filter(inRange)
    .sort(compareCalendarItems)
    .slice(0, FRAME_CALENDAR_LIMITS.items);

  const runBudget = FRAME_CALENDAR_LIMITS.items - primary.length;

  const runs =
    runBudget > 0
      ? plannedMapped
          .filter((item) => item.kind === 'run')
          .sort(compareCalendarItems)
          .slice(0, runBudget)
      : [];

  return [...primary, ...runs].sort(compareCalendarItems).map((item) => {
    const chip = chipTime(item.start, Boolean(item.continues), range.timeZone);

    return chip ? { ...item, chipTime: chip } : item;
  });
};

export const buildFrameCalendar = ({
  request,
  sources,
  list,
  dashboard,
  archived = [],
  theme,
  clock,
}: {
  request: FrameCalendarRequest;
  sources: CalendarSources;
  list: CalendarList;
  dashboard: Dashboard;
  archived?: readonly Ticket[];
  theme: FrameTheme;
  clock: Clock;
}): FrameCalendar => {
  const { view, date, range } = request;
  const resolver = colorResolver(theme);
  const calendars = buildCalendarInfos(list, resolver);
  const byKey = new Map(calendars.map((calendar) => [calendar.key, calendar]));
  const today = dayOf(clock.now, range.timeZone);
  const crons = dashboard.crons ?? [];

  const schedules = crons
    .filter((cron) => cron.enabled)
    .slice(0, FRAME_CALENDAR_LIMITS.schedules)
    .map((cron) => ({
      id: clip(cron.id, ID_MAX),
      name: clip(cron.name, TITLE),
      schedule: clip(describeSchedule(cron.schedule), TITLE),
      enabled: cron.enabled,
    }));

  const plannedCtx: PlannedContext = {
    dashboard,
    archived,
    clock,
    today,
    kindColors: resolver.kindColors,
    cronsById: new Map(crons.map((cron) => [cron.id, cron])),
    conversationsByKey: new Map(conversationsOf(dashboard).map((ticket) => [ticket.key, ticket])),
  };

  const items = collectCalendarItems(
    sources,
    daysInRange(range.start, range.end),
    range,
    byKey,
    resolver,
    plannedItems(dashboard, range, clock.now),
    plannedCtx,
  );

  const errors = [sources.homeError, sources.googleError, ...list.errors]
    .filter((value): value is string => Boolean(value))
    .map((value) => clip(value, TITLE))
    .slice(0, FRAME_CALENDAR_LIMITS.errors);

  return {
    start: range.start,
    end: range.end,
    timeZone: clip(range.timeZone, TITLE),
    today,
    label: periodLabel(date, view),
    anchors: anchorsOf(request),
    showsToday: showsDay(parseDate(today), date, view),
    kindColors: resolver.kindColors,
    calendars,
    schedules,
    items,
    errors,
    ...(sources.reading ? { reading: true } : {}),
  };
};
