import type { CalendarRange } from '@visor/shared/calendar';
import type { CalendarSources } from '@visor/shared/calendar-sources';

import type { GoogleCalendar, GoogleCalendarClient } from '~/server/google/calendar';

import { calendarRangeInstants } from './actions';
import { failure } from './home-source';

export type GoogleRead = Required<Pick<CalendarSources, 'google'>> &
  Pick<CalendarSources, 'googleError'>;

/** The agent's Google calendars, where its connection is set up. */
export type GoogleSource = {
  configured: () => Promise<boolean>;
  client: Pick<GoogleCalendarClient, 'calendars' | 'events'>;
};

// Every calendar the agent's account sees; one that fails leaves the others showing and says why.
export const readGoogle = async (
  client: GoogleSource['client'],
  calendars: GoogleCalendar[],
  range: CalendarRange,
): Promise<GoogleRead> => {
  const { start, end } = calendarRangeInstants(range);

  const reads = await Promise.allSettled(
    calendars.map((calendar) => client.events(calendar, new Date(start), new Date(end))),
  );

  const failed = calendars.filter((_, index) => reads[index]?.status === 'rejected');

  return {
    google: reads.flatMap((read) => (read.status === 'fulfilled' ? read.value : [])),
    ...(failed.length
      ? {
          googleError: `Couldn't read ${failed.map(({ name }) => name).join(', ')} from Google.`,
        }
      : {}),
  };
};

export const googleListError = (error: unknown) =>
  `Google's calendars couldn't be read: ${failure(error)}`;
