import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { DEFAULT_REMINDER } from '@visor/shared/calendar';

import type { OwnerPrincipal } from '@/server/auth/principal';
import { createCalendarActions, type EventMoved } from '@/server/calendar/actions';
import {
  createExternalReminders,
  type ExternalReminders,
} from '@/server/calendar/external-reminders';
import { createGoogleEvents, type GoogleEvents } from '@/server/calendar/google-events';
import { type CalendarSourcesReader, createCalendarSources } from '@/server/calendar/sources';
import { type CronActions } from '@/server/crons/actions';
import { type GoogleCalendarClient } from '@/server/google/calendar';
import { type GoogleConfigStore } from '@/server/google/config';
import { type HomeAssistantClient } from '@/server/home-assistant/client';
import type { FeatureContext } from '@/server/runtime/feature-context';
import { type ReadSettings } from '@/server/settings/repository';

import { movedRun } from './follow';

const context = BACKGROUND_CONTEXT;

// Every calendar Visor reads, the reminders it keeps for other calendars' events, and adding to Google.
type Clocked = { owner?: OwnerPrincipal; now?: () => number };

export const createCalendarServices = ({
  late,
  owner,
  now,
  home,
  googleConfig,
  googleCalendar,
  readSettings,
  piEvents,
}: Clocked & {
  late: FeatureContext;
  home: HomeAssistantClient;
  googleConfig: GoogleConfigStore;
  googleCalendar: GoogleCalendarClient;
  readSettings: ReadSettings;
  piEvents: ReturnType<typeof createCalendarActions>;
}) => {
  const externalReminders = createExternalReminders({
    harness: late.harness,
    root: late.root,
    owner,
    context,
    now,
  });

  // Visor's events need its owner; without one there are only the other calendars'.
  const calendarSources = createCalendarSources({
    events: async (range, reader = owner, readContext) =>
      reader ? piEvents.listCalendarEvents(range, reader, readContext) : [],
    home,
    google: {
      configured: async () => Boolean(await googleConfig.read()),
      client: googleCalendar,
    },
    reminders: externalReminders.read,
    reminder: async () => (await readSettings()).eventReminder ?? DEFAULT_REMINDER,
    hidden: async () => (await readSettings()).hiddenCalendars ?? [],
    newEvents: async () => (await readSettings()).newEventCalendar,
    styles: async () => (await readSettings()).calendarStyles,
  });

  const googleEvents = createGoogleEvents({
    sources: calendarSources,
    client: googleCalendar,
    reminders: externalReminders,
  });

  return { calendarSources, externalReminders, googleEvents };
};

/** A moved event's runs scheduled once beside it move with it, whether moved here or synced. */
export const followMovedEvents =
  (crons: Pick<CronActions, 'followEvent'>): EventMoved =>
  (tx, id, before, after) =>
    crons.followEvent(tx, id, (at, timeZone) => movedRun(at, timeZone, before, after));

export const createCalendarFeature = ({
  late,
  options,
  crons,
  calendarSources,
  externalReminders,
  googleEvents,
}: {
  late: FeatureContext;
  options: Clocked;
  crons: Pick<CronActions, 'followEvent'>;
  calendarSources: CalendarSourcesReader;
  externalReminders: ExternalReminders;
  googleEvents: GoogleEvents;
}) => ({
  ...createCalendarActions({
    ...late,
    owner: options.owner,
    now: options.now,
    onMoved: followMovedEvents(crons),
  }),
  listCalendarSources: calendarSources.read,
  setExternalReminder: externalReminders.set,
  listCalendars: calendarSources.calendars,
  ...googleEvents,
});
