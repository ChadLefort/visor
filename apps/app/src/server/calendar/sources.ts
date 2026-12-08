import type { Context } from '@earendil-works/chord/context';
import { fromAbsolute, toCalendarDate } from '@internationalized/date';
import { DEFAULT_REMINDER } from '@visor/shared/calendar/calendar';
import type { CalendarEvent, CalendarRange, Reminder } from '@visor/shared/calendar/calendar';
import { calendarHidden, calendarKey } from '@visor/shared/calendar/calendar-sources';
import type {
  CalendarInfo,
  CalendarList,
  CalendarSource,
  CalendarSources,
  CalendarStyle,
} from '@visor/shared/calendar/calendar-sources';

import type { OwnerPrincipal } from '~/server/auth/principal';
import { createPromiseCache, within } from '~/server/cache/promises';
import type { GoogleCalendar } from '~/server/google/calendar';
import { machineTimeZone } from '~/server/time/local-day';

import { googleListError, readGoogle } from './google-source';
import type { GoogleRead, GoogleSource } from './google-source';
import { failure, homeCalendars, readHome } from './home-source';
import type { HomeCalendars, HomeRead } from './home-source';

const TTL_MS = 2 * 60_000;
// Reads kept at once: each source's list, the dashboard's range, a month or two the Calendar
// shows, and some to spare.
const CACHED_READS = 12;
// The dashboard waits this long on a range's first read before showing Visor's events alone.
const FIRST_READ_MS = 2000;

const NO_REMINDERS: Record<string, Reminder> = {};
const NOTHING_HIDDEN: readonly string[] = [];

// The owner's own reminders, on events from another calendar they can't change there.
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
  google?: GoogleSource;
  reminders?: (owner?: OwnerPrincipal, context?: Context) => Promise<Record<string, Reminder>>;
  reminder?: () => Promise<Reminder>;
  hidden?: () => Promise<readonly string[]>;
  newEvents?: () => Promise<string | undefined>;
  styles?: () => Promise<Record<string, CalendarStyle> | undefined>;
  now?: () => number;
  firstReadMs?: number;
};

/**
 * What Visor read once for everyone asking in the next couple of minutes, and the last answer for a
 * glance to show while it's read again. A failed reread keeps the answer before it.
 */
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
    /** The last answer at once while a stale one's read again; a first read waits only briefly. */
    glance: (key: string, read: () => Promise<T>, missing: T) => {
      const current = cache.read(key, read);
      const last = cache.last(key);

      if (last) return Promise.resolve(last.value);

      return within(current, firstReadMs, missing);
    },
    clear: cache.clear,
  };
};

type Reads<T> = ReturnType<typeof createReads<T>>;

type Reading = Pick<CalendarSources, 'reading'>;

const createReadCache = (now: () => number, firstReadMs: number) => ({
  home: createReads<HomeRead & Reading>(now, firstReadMs),
  google: createReads<GoogleRead & Reading>(now, firstReadMs),
  homeCalendars: createReads<Awaited<ReturnType<typeof homeCalendars>>>(now, firstReadMs),
  googleCalendars: createReads<GoogleCalendar[]>(now, firstReadMs),
});

type ReadCache = ReturnType<typeof createReadCache>;

type Remember = <T>(reads: Reads<T>, key: string, read: () => Promise<T>, missing: T) => Promise<T>;

const rangeKey = (range: CalendarRange) => `${range.start}/${range.end}/${range.timeZone}`;

const homeRead = async (
  options: CalendarSourcesOptions,
  cache: ReadCache,
  remember: Remember,
  range: CalendarRange,
): Promise<HomeRead & Reading> =>
  (await options.home.configured())
    ? remember(cache.home, rangeKey(range), () => readHome(options.home, range), {
        home: [],
        reading: true,
      })
    : { home: [] };

const googleCalendars = (source: GoogleSource, cache: ReadCache) =>
  cache.googleCalendars.remember('google', () => source.client.calendars());

const googleRead = async (
  { google }: CalendarSourcesOptions,
  cache: ReadCache,
  remember: Remember,
  range: CalendarRange,
): Promise<GoogleRead & Reading> => {
  if (!google || !(await google.configured())) return { google: [] };

  return remember(
    cache.google,
    rangeKey(range),
    async (): Promise<GoogleRead> => {
      try {
        return await readGoogle(google.client, await googleCalendars(google, cache), range);
      } catch (error) {
        return { google: [], googleError: googleListError(error) };
      }
    },
    { google: [], reading: true },
  );
};

const collect = async (
  options: CalendarSourcesOptions,
  cache: ReadCache,
  remember: Remember,
  read: {
    range: CalendarRange;
    owner?: OwnerPrincipal;
    context?: Context;
    hidden: readonly string[];
  },
): Promise<CalendarSources> => {
  const [events, home, google, reminders, reminder] = await Promise.all([
    options.events(read.range, read.owner, read.context),
    homeRead(options, cache, remember, read.range),
    googleRead(options, cache, remember, read.range),
    options.reminders?.(read.owner, read.context) ?? NO_REMINDERS,
    options.reminder?.() ?? DEFAULT_REMINDER,
  ]);

  const hidden = new Set(read.hidden);

  const shown = (source: CalendarSource) => (event: { calendar: { id: string } }) =>
    !calendarHidden(hidden, source, event.calendar.id);

  const { reading: homeReading, ...homeRest } = home;
  const { reading: googleReading, ...googleRest } = google;

  return {
    events: hidden.has('pi') ? [] : events,
    ...homeRest,
    home: withReminders(home.home.filter(shown('home-assistant')), reminders),
    ...googleRest,
    google: withReminders(google.google.filter(shown('google')), reminders),
    reminder,
    ...(homeReading || googleReading ? { reading: true } : {}),
  };
};

type Listed = { calendars: Omit<CalendarInfo, 'hidden'>[]; error?: string };

const listHome = async (options: CalendarSourcesOptions, cache: ReadCache): Promise<Listed> => {
  if (!(await options.home.configured())) return { calendars: [] };

  try {
    const calendars = await cache.homeCalendars.remember('home', () => homeCalendars(options.home));

    return {
      calendars: calendars.map(({ id, name }) => ({
        key: calendarKey('home-assistant', id),
        source: 'home-assistant',
        name,
        writable: false,
      })),
    };
  } catch (error) {
    return {
      calendars: [],
      error: `Home Assistant's calendars couldn't be read: ${failure(error)}`,
    };
  }
};

const listGoogle = async (
  { google }: CalendarSourcesOptions,
  cache: ReadCache,
): Promise<Listed> => {
  if (!google || !(await google.configured())) return { calendars: [] };

  try {
    return {
      calendars: (await googleCalendars(google, cache)).map(({ id, name, writable, color }) => ({
        key: calendarKey('google', id),
        source: 'google',
        name,
        writable,
        ...(color ? { color } : {}),
      })),
    };
  } catch (error) {
    return { calendars: [], error: googleListError(error) };
  }
};

const listCalendars = async (
  options: CalendarSourcesOptions,
  cache: ReadCache,
): Promise<CalendarList> => {
  const [hidden, chosen, styles, home, google] = await Promise.all([
    options.hidden?.() ?? NOTHING_HIDDEN,
    options.newEvents?.(),
    options.styles?.(),
    listHome(options, cache),
    listGoogle(options, cache),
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

  // A choice that's gone, can't be written or whose source is hidden falls back to Visor's own.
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

/**
 * The one read of every calendar Visor shows: its own events, fresh each time, and Home Assistant's
 * and Google's, read once per range for a couple of minutes however many callers ask at once.
 * Without either it's Visor's events alone, one failing never hides the others, and calendars the
 * owner hid stay out.
 */
export const createCalendarSources = (options: CalendarSourcesOptions) => {
  const cache = createReadCache(options.now ?? Date.now, options.firstReadMs ?? FIRST_READ_MS);
  const waiting: Remember = (reads, key, read) => reads.remember(key, read);
  const glancing: Remember = (reads, key, read, missing) => reads.glance(key, read, missing);

  return {
    read: async (range: CalendarRange, owner?: OwnerPrincipal, context?: Context) =>
      collect(options, cache, waiting, {
        range,
        owner,
        context,
        hidden: (await options.hidden?.()) ?? NOTHING_HIDDEN,
      }),
    glance: async (range: CalendarRange) =>
      collect(options, cache, glancing, {
        range,
        hidden: (await options.hidden?.()) ?? NOTHING_HIDDEN,
      }),
    readAll: (range: CalendarRange) =>
      collect(options, cache, waiting, { range, hidden: NOTHING_HIDDEN }),
    external: async () =>
      (await options.home.configured()) || Boolean(await options.google?.configured()),
    calendars: () => listCalendars(options, cache),
    writableGoogle: async (id: string) => {
      if (!options.google || !(await options.google.configured())) return undefined;

      return (await googleCalendars(options.google, cache)).find(
        (calendar) => calendar.id === id && calendar.writable,
      );
    },
    clear: () => {
      for (const reads of Object.values(cache)) reads.clear();
    },
  };
};

export type CalendarSourcesReader = ReturnType<typeof createCalendarSources>;

/**
 * Yesterday through the next two days where Visor runs, which the dashboard and the heartbeat both
 * read, so a reminder up to a day ahead is in it before it's due.
 */
export const aroundToday = (at: number): CalendarRange => {
  const timeZone = machineTimeZone();
  const today = toCalendarDate(fromAbsolute(at, timeZone));

  return {
    start: today.subtract({ days: 1 }).toString(),
    end: today.add({ days: 3 }).toString(),
    timeZone,
  };
};
