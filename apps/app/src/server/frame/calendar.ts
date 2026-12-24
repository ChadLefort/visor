import { parseDate, startOfMonth } from '@internationalized/date';
import type { CalendarDate } from '@internationalized/date';
import {
  FRAME_CALENDAR_KINDS,
  FRAME_CALENDAR_LIMITS,
  frameReminderText,
} from '@visor/frame-shared/wire/calendar';
import type {
  FrameCalendar,
  FrameCalendarItem,
  FrameCalendarKindColors,
  FrameCalendarSourceInfo,
} from '@visor/frame-shared/wire/calendar';
import { FRAME_LIMITS } from '@visor/frame-shared/wire/frame';
import type { FrameTheme } from '@visor/frame-shared/wire/frame';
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
  daysInRange,
  dayWindows,
  eventDays,
  instantDay,
  periodLabel,
  shownReminder,
  showsDay,
} from '@visor/shared/calendar/calendar-view';
import type { CalendarView, DayWindow } from '@visor/shared/calendar/calendar-view';
import type { PlannedItem } from '@visor/shared/calendar/planned';
import { descriptionFormat } from '@visor/shared/calendar/rich-text';
import { isChat } from '@visor/shared/chats/ticket';
import type { Ticket } from '@visor/shared/chats/ticket';
import { describeSchedule } from '@visor/shared/crons/cron-schedule';
import type { Cron } from '@visor/shared/crons/crons';
import { conversationsOf } from '@visor/shared/home/dashboard';
import type { Dashboard } from '@visor/shared/home/dashboard';
import { dayOf } from '@visor/shared/needs-you/needs-you-calendar';

import { within } from '~/server/cache/promises';
import { plannedItems } from '~/server/calendar/planned';
import { aroundToday } from '~/server/calendar/sources';
import { clip } from '~/server/chats/text';
import type { Clock } from '~/server/needs/rows';

import { frameChat, notesText, todoDetails } from './today';

export type FrameCalendarReader = {
  read: (range: CalendarRange) => Promise<CalendarSources>;
  calendars: () => Promise<CalendarList>;
};

const CALENDAR_WAIT_MS = 10_000;

// oxlint-disable-next-line visor/comments -- a calendar's first read can still be going at startup
/**
 * Right after Visor starts, a calendar's first read may still be going, and the dashboard leaves its
 * events out meanwhile. Reading the same range joins that read, so Today looks again once it's done
 * rather than show a minute of no events on the frame.
 */
export const todayDashboard = async (
  { dashboard, calendar }: { dashboard: () => Promise<Dashboard>; calendar?: FrameCalendarReader },
  now: number,
) => {
  const first = await dashboard();

  if (!first.upcoming?.reading || !calendar) return first;

  await within(
    calendar.read(aroundToday(now)).catch(() => undefined),
    CALENDAR_WAIT_MS,
    undefined,
  );

  return dashboard();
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
    event: named(FRAME_CALENDAR_KINDS.event.color),
    home: named(FRAME_CALENDAR_KINDS.home.color),
    google: named(FRAME_CALENDAR_KINDS.google.color),
    todo: named(FRAME_CALENDAR_KINDS.todo.color),
    snoozed: named(FRAME_CALENDAR_KINDS.snoozed.color),
    run: named(FRAME_CALENDAR_KINDS.run.color),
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

const reminderFields = (
  time: CalendarEvent['time'] | HomeCalendarEvent['time'],
  reminder: Reminder | undefined,
  fallback: Reminder,
) => {
  const shown = shownReminder(time, reminder, fallback);

  return shown ? frameReminderText(shown) : {};
};

type Resolver = ReturnType<typeof colorResolver>;

type EventSource = Pick<
  FrameCalendarItem,
  'kind' | 'color' | 'icon' | 'calendarKey' | 'calendar'
> & {
  prefix: string;
  notes: ReturnType<typeof notesText>;
};

const eventItems = (
  event: CalendarEvent | HomeCalendarEvent | GoogleCalendarEvent,
  source: EventSource,
  windows: readonly DayWindow[],
  zone: string,
  fallback: Reminder,
): FrameCalendarItem[] =>
  eventDays(event.time, windows).map(({ key }): FrameCalendarItem => {
    const { time } = event;

    return {
      id: clip(`${source.prefix}:${event.id}:${key}`, ID_MAX),
      kind: source.kind,
      title: clip(event.title, TITLE),
      day: key,
      ...(time.kind === 'timed'
        ? {
            start: time.start,
            end: time.end,
            ...(instantDay(time.start, zone) < key ? { continues: true } : {}),
          }
        : { allDay: true }),
      color: source.color,
      ...(source.icon ? { icon: source.icon } : {}),
      calendarKey: source.calendarKey,
      calendar: source.calendar,
      ...(event.location?.trim() ? { location: clip(event.location.trim(), TITLE) } : {}),
      ...source.notes,
      ...reminderFields(event.time, event.reminder, fallback),
    };
  });

const visorEventItems = (
  events: readonly CalendarEvent[],
  windows: readonly DayWindow[],
  zone: string,
  fallback: Reminder,
  color: string,
): FrameCalendarItem[] =>
  events.flatMap((event) =>
    eventItems(
      event,
      {
        prefix: 'pi',
        kind: 'event',
        color,
        calendarKey: 'pi',
        calendar: 'Visor calendar',
        notes: notesText(event.body, 'text'),
      },
      windows,
      zone,
      fallback,
    ),
  );

const externalEventItems = (
  source: 'home-assistant' | 'google',
  events: readonly (HomeCalendarEvent | GoogleCalendarEvent)[],
  windows: readonly DayWindow[],
  zone: string,
  fallback: Reminder,
  byKey: ReadonlyMap<string, FrameCalendarSourceInfo>,
  markOf: Resolver['markOf'],
): FrameCalendarItem[] =>
  events.flatMap((event) => {
    const key = calendarKey(source, event.calendar.id);
    const info = byKey.get(key) ?? markOf({ key, name: event.calendar.name });

    return eventItems(
      event,
      {
        prefix: source,
        kind: source === 'google' ? 'google' : 'home',
        color: info.color,
        icon: info.icon,
        calendarKey: clip(key, ID_MAX),
        calendar: clip(event.calendar.name, TITLE),
        notes: notesText(event.description, descriptionFormat(source)),
      },
      windows,
      zone,
      fallback,
    );
  });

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
  const windows = dayWindows(days, range.timeZone);
  const inRange = (item: FrameCalendarItem) => item.day >= range.start && item.day < range.end;
  const plannedMapped = mapPlanned(planned, plannedCtx).filter(inRange);

  const external = (
    source: Parameters<typeof externalEventItems>[0],
    events: CalendarSources['home'],
  ) =>
    externalEventItems(source, events, windows, range.timeZone, fallback, byKey, resolver.markOf);

  const primary = [
    ...visorEventItems(
      sources.events,
      windows,
      range.timeZone,
      fallback,
      resolver.kindColors.event,
    ),
    ...external('home-assistant', sources.home),
    ...external('google', sources.google ?? []),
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

const enabledSchedules = (crons: NonNullable<Dashboard['crons']>) =>
  crons
    .filter((cron) => cron.enabled)
    .slice(0, FRAME_CALENDAR_LIMITS.schedules)
    .map((cron) => ({
      id: clip(cron.id, ID_MAX),
      name: clip(cron.name, TITLE),
      schedule: clip(describeSchedule(cron.schedule), TITLE),
      enabled: cron.enabled,
    }));

const plannedContext = (
  given: Pick<PlannedContext, 'dashboard' | 'archived' | 'clock' | 'today' | 'kindColors'>,
): PlannedContext => ({
  ...given,
  cronsById: new Map((given.dashboard.crons ?? []).map((cron) => [cron.id, cron])),
  conversationsByKey: new Map(
    conversationsOf(given.dashboard).map((ticket) => [ticket.key, ticket]),
  ),
});

const calendarErrors = (sources: CalendarSources, list: CalendarList) =>
  [sources.homeError, sources.googleError, ...list.errors]
    .filter((value): value is string => Boolean(value))
    .map((value) => clip(value, TITLE))
    .slice(0, FRAME_CALENDAR_LIMITS.errors);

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

  const plannedCtx = plannedContext({
    dashboard,
    archived,
    clock,
    today,
    kindColors: resolver.kindColors,
  });

  const items = collectCalendarItems(
    sources,
    daysInRange(parseDate(range.start), parseDate(range.end)),
    range,
    byKey,
    resolver,
    plannedItems(dashboard, range, clock.now),
    plannedCtx,
  );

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
    schedules: enabledSchedules(dashboard.crons ?? []),
    items,
    errors: calendarErrors(sources, list),
    ...(sources.reading ? { reading: true } : {}),
  };
};
