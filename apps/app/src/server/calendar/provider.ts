import type { CalendarRange } from '@visor/shared/calendar';
import { type CalendarInfo, calendarKey } from '@visor/shared/calendar-sources';

import { calendarRangeInstants } from './range';

export type ProviderCalendar = { id: string; name: string; writable?: boolean; color?: string };

/** Another service's calendars Visor reads beside its own: Home Assistant's or Google's. */
export type CalendarProvider<C extends ProviderCalendar, E> = {
  source: 'home-assistant' | 'google';
  name: string;
  configured: () => Promise<boolean>;
  calendars: () => Promise<C[]>;
  events: (calendar: C, start: Date, end: Date) => Promise<E[]>;
};

export type ProviderRead<E> = { events: E[]; error?: string };

const listError = (name: string, error: unknown) =>
  `${name}'s calendars couldn't be read: ${error instanceof Error ? error.message : String(error)}`;

// Every calendar the provider has; one that fails leaves the others showing and says why.
export const readProvider = async <C extends ProviderCalendar, E>(
  provider: CalendarProvider<C, E>,
  range: CalendarRange,
  calendars: () => Promise<C[]> = provider.calendars,
): Promise<ProviderRead<E>> => {
  let read: C[];

  try {
    read = await calendars();
  } catch (error) {
    return { events: [], error: listError(provider.name, error) };
  }

  const { start, end } = calendarRangeInstants(range);

  const reads = await Promise.allSettled(
    read.map((calendar) => provider.events(calendar, new Date(start), new Date(end))),
  );

  const failed = read.filter((_, index) => reads[index]?.status === 'rejected');

  return {
    events: reads.flatMap((result) => (result.status === 'fulfilled' ? result.value : [])),
    ...(failed.length
      ? {
          error: `Couldn't read ${failed.map(({ name }) => name).join(', ')} from ${provider.name}.`,
        }
      : {}),
  };
};

export type Listed = { calendars: Omit<CalendarInfo, 'hidden'>[]; error?: string };

export const listProvider = async <C extends ProviderCalendar, E>(
  provider: CalendarProvider<C, E>,
  calendars: () => Promise<C[]>,
): Promise<Listed> => {
  if (!(await provider.configured())) return { calendars: [] };

  try {
    return {
      calendars: (await calendars()).map(({ id, name, writable, color }) => ({
        key: calendarKey(provider.source, id),
        source: provider.source,
        name,
        writable: writable ?? false,
        ...(color ? { color } : {}),
      })),
    };
  } catch (error) {
    return { calendars: [], error: listError(provider.name, error) };
  }
};
