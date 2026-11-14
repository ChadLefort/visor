import type { Context } from '@earendil-works/chord/context';
import { fromAbsolute, toCalendarDate } from '@internationalized/date';
import {
  type CalendarEvent,
  type CalendarRange,
  DEFAULT_REMINDER,
  type Reminder,
} from '@visor/shared/calendar';
import {
  calendarHidden,
  type CalendarInfo,
  calendarKey,
  type CalendarList,
  type CalendarSource,
  type CalendarSources,
  type CalendarStyle,
} from '@visor/shared/calendar-sources';

import type { OwnerPrincipal } from '@/server/auth/principal';
import { createPromiseCache } from '@/server/cache/promises';
import type { GoogleCalendar } from '@/server/google/calendar';

import { googleListError, type GoogleRead, type GoogleSource, readGoogle } from './google-source';
import { failure, type HomeCalendars, homeCalendars, type HomeRead, readHome } from './home-source';

// Other calendars are read again after this long, however often Visor asks.
const TTL_MS = 2 * 60_000;
// Reads kept at once: each source's list, the dashboard's range, a month or two the Calendar
// shows, and some to spare.
const CACHED_READS = 12;
// The dashboard waits this long on a range's first read before showing Visor's events alone.
const FIRST_READ_MS = 2_000;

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
  /** Visor's own events in a range, as the Calendar lists them. */
  events: (
    range: CalendarRange,
    owner?: OwnerPrincipal,
    context?: Context,
  ) => Promise<CalendarEvent[]>;
  home: HomeCalendars;
  /** The agent's Google calendars, where its connection is set up. */
  google?: GoogleSource;
  /** The owner's own reminders for other calendars' events, read fresh each time. */
  reminders?: (owner?: OwnerPrincipal, context?: Context) => Promise<Record<string, Reminder>>;
  /** The owner's default reminder, from Settings each time. */
  reminder?: () => Promise<Reminder>;
  /** Calendars the owner keeps out of sight, by key, from Settings each time. */
  hidden?: () => Promise<readonly string[]>;
  /** Where the owner's new events go, by key, from Settings each time. */
  newEvents?: () => Promise<string | undefined>;
  /** The owner's own colors and icons for calendars, by key. */
  styles?: () => Promise<Record<string, CalendarStyle> | undefined>;
  now?: () => number;
  /** How long a glance waits on a first read of the other calendars. */
  firstReadMs?: number;
};

const within = <T>(read: Promise<T>, ms: number, missing: T) => {
  let timer: ReturnType<typeof setTimeout> | undefined;

  return Promise.race([
    read,
    new Promise<T>((resolve) => {
      timer = setTimeout(() => resolve(missing), ms);
    }),
  ]).finally(() => clearTimeout(timer));
};

/**
 * What Visor read once for everyone asking in the next couple of minutes, and the last answer for a
 * glance to show while it's read again. A failed reread keeps the answer before it.
 */
const createReadCache = (now: () => number, firstReadMs: number) => {
  const cache = createPromiseCache<string, unknown>({
    ttlMs: TTL_MS,
    maxEntries: CACHED_READS,
    cacheErrors: true,
    lastGood: true,
    now,
  });

  return {
    remember: <T>(key: string, read: () => Promise<T>) => cache.read(key, read) as Promise<T>,
    /** The last answer at once while a stale one's read again; a first read waits only briefly. */
    glance: <T>(key: string, read: () => Promise<T>, missing: T) => {
      const current = cache.read(key, read) as Promise<T>;
      const last = cache.last(key);

      if (last) return Promise.resolve(last.value as T);

      return within(current, firstReadMs, missing);
    },
    clear: cache.clear,
  };
};

type ReadCache = ReturnType<typeof createReadCache>;

/** How a read gets the other calendars' answer for a key: waiting on it, or a glance. */
type Remember = <T>(key: string, read: () => Promise<T>, missing: T) => Promise<T>;

const rangeKey = (range: CalendarRange) => `${range.start}/${range.end}/${range.timeZone}`;

/** A glance that stopped waiting says the read is still going. */
type Reading = Pick<CalendarSources, 'reading'>;

const homeRead = async (
  options: CalendarSourcesOptions,
  remember: Remember,
  range: CalendarRange,
): Promise<HomeRead & Reading> =>
  (await options.home.configured())
    ? remember<HomeRead & Reading>(`home/${rangeKey(range)}`, () => readHome(options.home, range), {
        home: [],
        reading: true,
      })
    : { home: [] };

const googleCalendars = (source: GoogleSource, cache: ReadCache) =>
  cache.remember<GoogleCalendar[]>('google/calendars', () => source.client.calendars());

const googleRead = async (
  { google }: CalendarSourcesOptions,
  cache: ReadCache,
  remember: Remember,
  range: CalendarRange,
): Promise<GoogleRead & Reading> => {
  if (!google || !(await google.configured())) return { google: [] };

  return remember<GoogleRead & Reading>(
    `google/${rangeKey(range)}`,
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
    homeRead(options, remember, read.range),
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
    const calendars = await cache.remember('home/calendars', () => homeCalendars(options.home));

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
  const waiting: Remember = (key, read) => cache.remember(key, read);
  const glancing: Remember = (key, read, missing) => cache.glance(key, read, missing);

  return {
    read: async (range: CalendarRange, owner?: OwnerPrincipal, context?: Context) =>
      collect(options, cache, waiting, {
        range,
        owner,
        context,
        hidden: (await options.hidden?.()) ?? NOTHING_HIDDEN,
      }),
    /**
     * The same read without waiting on the other calendars, for the dashboard: what they last said
     * while they're read again behind it.
     */
    glance: async (range: CalendarRange) =>
      collect(options, cache, glancing, {
        range,
        hidden: (await options.hidden?.()) ?? NOTHING_HIDDEN,
      }),
    /** Every calendar's events, hidden ones too, for the heartbeat, which keeps its own choices. */
    readAll: (range: CalendarRange) =>
      collect(options, cache, waiting, { range, hidden: NOTHING_HIDDEN }),
    /** Whether Home Assistant's or Google's calendars are read, which change without Visor knowing. */
    external: async () =>
      (await options.home.configured()) || Boolean(await options.google?.configured()),
    /** Every calendar Visor can see, hidden or not, and where new events go. */
    calendars: () => listCalendars(options, cache),
    /** The agent's Google calendar with this id, if it can add events to it. */
    writableGoogle: async (id: string) => {
      if (!options.google || !(await options.google.configured())) return undefined;

      return (await googleCalendars(options.google, cache)).find(
        (calendar) => calendar.id === id && calendar.writable,
      );
    },
    /** Forgets what the other calendars said, as when a connection changes or an event is added. */
    clear: () => cache.clear(),
  };
};

export type CalendarSourcesReader = ReturnType<typeof createCalendarSources>;

/**
 * Yesterday through the next two days where Visor runs, which the dashboard and the heartbeat both
 * read, so a reminder up to a day ahead is in it before it's due.
 */
export const aroundToday = (at: number): CalendarRange => {
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const today = toCalendarDate(fromAbsolute(at, timeZone));

  return {
    start: today.subtract({ days: 1 }).toString(),
    end: today.add({ days: 3 }).toString(),
    timeZone,
  };
};
