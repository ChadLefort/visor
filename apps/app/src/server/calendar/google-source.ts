import type { GoogleCalendarEvent } from '@visor/shared/calendar-sources';

import type { GoogleCalendar, GoogleCalendarClient } from '@/server/google/calendar';

import type { CalendarProvider } from './provider';

/** The agent's Google calendars, where its connection is set up. */
export type GoogleSource = {
  configured: () => Promise<boolean>;
  client: Pick<GoogleCalendarClient, 'calendars' | 'events'>;
};

export const googleProvider = (
  google: GoogleSource,
): CalendarProvider<GoogleCalendar, GoogleCalendarEvent> => ({
  source: 'google',
  name: 'Google',
  configured: () => google.configured(),
  calendars: () => google.client.calendars(),
  events: (calendar, start, end) => google.client.events(calendar, start, end),
});
