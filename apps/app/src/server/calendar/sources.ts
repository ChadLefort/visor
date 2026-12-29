import type { Context } from '@earendil-works/chord/context';
import { fromAbsolute, toCalendarDate } from '@internationalized/date';
import type { CalendarEvent, CalendarRange, Reminder } from '@visor/shared/calendar/calendar';
import { calendarHidden, calendarKey } from '@visor/shared/calendar/calendar-sources';
import type {
  CalendarInfo,
  CalendarList,
  CalendarSource,
  CalendarSources,
  CalendarStyle,
} from '@visor/shared/calendar/calendar-sources';
import { localTimeZone } from '@visor/shared/time/time-zone';

import type { OwnerPrincipal } from '~/server/auth/principal';
import { createPromiseCache, within } from '~/server/cache/promises';
import type { GoogleCalendarClient } from '~/server/google/calendar';

import { calendarRangeInstants } from './actions';
import { homeSource } from './home-source';
import type { HomeCalendars } from './home-source';

const TTL_MS = 2 * 60_000;
// Reads kept at once: each source's list, the dashboard's range, a month or two the Calendar
// shows, and some to spare.
const CACHED_READS = 12;
const FIRST_READ_MS = 2000;

const NOTHING_HIDDEN: readonly string[] = [];

const withReminders = <T extends { id: string }>(
  events: T[],
  reminders: Record<string, Reminder>,
) =>
  events.map((event) => {
    const own = reminders[event.id];

    return own ? { ...event, reminder: own } : event;
  });

type CalendarSourcesOptions = {
  events: (
    range: CalendarRange,
    owner?: OwnerPrincipal,
    context?: Context,
  ) => Promise<CalendarEvent[]>;
  home: HomeCalendars;
  google: {
    configured: () => Promise<boolean>;
    client: Pick<GoogleCalendarClient, 'calendars' | 'events'>;
  };
  reminders: (owner?: OwnerPrincipal, context?: Context) => Promise<Record<string, Reminder>>;
  reminder: () => Promise<Reminder>;
  hidden: () => Promise<readonly string[]>;
  newEvents: () => Promise<string | undefined>;
  styles: () => Promise<Record<string, CalendarStyle> | undefined>;
  now?: () => number;
  firstReadMs?: number;
};

const createReads = <T>(now: () => number, firstReadMs: number) => {
  const cache = createPromiseCache<string, T>({
    ttlMs: TTL_MS,
    maxEntries: CACHED_READS,
    cacheErrors: true,
    lastGood: true,
    now,
  });

  return {
    remember: (key: string, read: () => Promise<T>) => cache.read(key, read),
    glance: (key: string, read: () => Promise<T>, missing: T) => {
      const current = cache.read(key, read);
      const last = cache.last(key);

      if (last) return Promise.resolve(last.value);

      return within(current, firstReadMs, missing);
    },
    clear: cache.clear,
  };
};

type SourceCalendar = Pick<CalendarInfo, 'name' | 'writable' | 'color'> & { id: string };

type ExternalSource<Calendar extends SourceCalendar, Event> = {
  source: CalendarSource;
  label: string;
  configured: () => Promise<boolean>;
  calendars: () => Promise<Calendar[]>;
  events: (calendar: Calendar, start: Date, end: Date) => Promise<Event[]>;
};

type SourceRead<Event> = { events: Event[]; error?: string; reading?: boolean };

type Listed = { calendars: Omit<CalendarInfo, 'hidden'>[]; error?: string };

type ReadMode = 'wait' | 'glance';

const readSource = <Calendar extends SourceCalendar, Event>(
  { source, label, configured, calendars, events }: ExternalSource<Calendar, Event>,
  now: () => number,
  firstReadMs: number,
) => {
  const lists = createReads<Calendar[]>(now, firstReadMs);
  const ranges = createReads<SourceRead<Event>>(now, firstReadMs);
  const listed = () => lists.remember(source, calendars);

  const listError = (error: unknown) =>
    `${label}'s calendars couldn't be read: ${error instanceof Error ? error.message : String(error)}`;

  const readRange = async (range: CalendarRange): Promise<SourceRead<Event>> => {
    const { start, end } = calendarRangeInstants(range);
    let found: Calendar[];

    try {
      found = await listed();
    } catch (error) {
      return { events: [], error: listError(error) };
    }

    const reads = await Promise.allSettled(
      found.map((calendar) => events(calendar, new Date(start), new Date(end))),
    );

    const failed = found.filter((_, index) => reads[index]?.status === 'rejected');

    return {
      events: reads.flatMap((read) => (read.status === 'fulfilled' ? read.value : [])),
      ...(failed.length
        ? { error: `Couldn't read ${failed.map(({ name }) => name).join(', ')} from ${label}.` }
        : {}),
    };
  };

  return {
    configured,
    listed,
    read: async (range: CalendarRange, mode: ReadMode): Promise<SourceRead<Event>> => {
      if (!(await configured())) return { events: [] };

      const key = `${range.start}/${range.end}/${range.timeZone}`;
      const read = () => readRange(range);

      return mode === 'glance'
        ? ranges.glance(key, read, { events: [], reading: true })
        : ranges.remember(key, read);
    },
    list: async (): Promise<Listed> => {
      if (!(await configured())) return { calendars: [] };

      try {
        return {
          calendars: (await listed()).map(({ id, name, writable, color }) => ({
            key: calendarKey(source, id),
            source,
            name,
            writable,
            ...(color ? { color } : {}),
          })),
        };
      } catch (error) {
        return { calendars: [], error: listError(error) };
      }
    },
    clear: () => {
      lists.clear();
      ranges.clear();
    },
  };
};

const openSources = ({
  home,
  google,
  now = Date.now,
  firstReadMs = FIRST_READ_MS,
}: CalendarSourcesOptions) => ({
  home: readSource(homeSource(home), now, firstReadMs),
  google: readSource(
    {
      source: 'google',
      label: 'Google',
      configured: () => google.configured(),
      calendars: () => google.client.calendars(),
      events: (calendar, start, end) => google.client.events(calendar, start, end),
    },
    now,
    firstReadMs,
  ),
});

type ExternalSources = ReturnType<typeof openSources>;

const collect = async (
  options: CalendarSourcesOptions,
  external: ExternalSources,
  mode: ReadMode,
  read: {
    range: CalendarRange;
    owner?: OwnerPrincipal;
    context?: Context;
    hidden: readonly string[] | Promise<readonly string[]>;
  },
): Promise<CalendarSources> => {
  const [events, home, google, reminders, reminder, hiddenList] = await Promise.all([
    options.events(read.range, read.owner, read.context),
    external.home.read(read.range, mode),
    external.google.read(read.range, mode),
    options.reminders(read.owner, read.context),
    options.reminder(),
    read.hidden,
  ]);

  const hidden = new Set(hiddenList);

  const shown = (source: CalendarSource) => (event: { calendar: { id: string } }) =>
    !calendarHidden(hidden, source, event.calendar.id);

  return {
    events: hidden.has('pi') ? [] : events,
    home: withReminders(home.events.filter(shown('home-assistant')), reminders),
    ...(home.error ? { homeError: home.error } : {}),
    google: withReminders(google.events.filter(shown('google')), reminders),
    ...(google.error ? { googleError: google.error } : {}),
    reminder,
    ...(home.reading || google.reading ? { reading: true } : {}),
  };
};

const listCalendars = async (
  options: CalendarSourcesOptions,
  external: ExternalSources,
): Promise<CalendarList> => {
  const [hidden, chosen, styles, home, google] = await Promise.all([
    options.hidden(),
    options.newEvents(),
    options.styles(),
    external.home.list(),
    external.google.list(),
  ]);

  const hiddenKeys = new Set(hidden);

  const calendars = [
    { key: 'pi', source: 'pi' as const, name: 'Visor', writable: true },
    ...home.calendars,
    ...google.calendars,
  ].map((calendar) => {
    const style = styles?.[calendar.key];

    return {
      ...calendar,
      hidden: hiddenKeys.has(calendar.key) || hiddenKeys.has(calendar.source),
      ...(style ? { style } : {}),
    };
  });

  const newEvents =
    chosen &&
    calendars.some((item) => item.key === chosen && item.writable && !hiddenKeys.has(item.source))
      ? chosen
      : 'pi';

  return {
    calendars,
    newEvents,
    errors: [home.error, google.error].flatMap((error) => error ?? []),
  };
};

export const createCalendarSources = (options: CalendarSourcesOptions) => {
  const external = openSources(options);

  return {
    read: (range: CalendarRange, owner?: OwnerPrincipal, context?: Context) =>
      collect(options, external, 'wait', {
        range,
        owner,
        context,
        hidden: options.hidden(),
      }),
    glance: (range: CalendarRange) =>
      collect(options, external, 'glance', {
        range,
        hidden: options.hidden(),
      }),
    readAll: (range: CalendarRange) =>
      collect(options, external, 'wait', { range, hidden: NOTHING_HIDDEN }),
    external: async () =>
      (await external.home.configured()) || (await external.google.configured()),
    calendars: () => listCalendars(options, external),
    writableGoogle: async (id: string) => {
      if (!(await external.google.configured())) return undefined;

      return (await external.google.listed()).find(
        (calendar) => calendar.id === id && calendar.writable,
      );
    },
    clear: () => {
      external.home.clear();
      external.google.clear();
    },
  };
};

export type CalendarSourcesReader = ReturnType<typeof createCalendarSources>;

export const aroundToday = (at: number): CalendarRange => {
  const timeZone = localTimeZone();
  const today = toCalendarDate(fromAbsolute(at, timeZone));

  return {
    start: today.subtract({ days: 1 }).toString(),
    end: today.add({ days: 3 }).toString(),
    timeZone,
  };
};
