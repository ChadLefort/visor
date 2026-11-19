import { queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { CalendarEventInput, CalendarRange, ExternalReminder } from '@visor/shared/calendar';
import type { GoogleEventInput } from '@visor/shared/calendar-sources';
import { withChat } from '@visor/shared/links';
import { call } from '@visor/ui/api';
import { hc } from 'hono/client';

import type { CalendarApp } from '@/server/calendar/route';
import { refreshDashboard } from '@/web/data/update-dashboard';
import { writeAction } from '@/web/data/write-action';
import { invalidatePlanning } from '@/web/planning/queries';

const calendar = hc<CalendarApp>('/api').calendar;
export const CALENDAR_KEY = ['calendar'] as const;

const CALENDAR_SETTINGS = {
  settings: ['eventReminder', 'hiddenCalendars', 'calendarStyles', 'newEventCalendar'],
} as const;

/** Every calendar's events over a range, kept fresh while something shows them. */
export const calendarEventsOptions = (range: CalendarRange) =>
  queryOptions({
    queryKey: [...CALENDAR_KEY, range],
    meta: CALENDAR_SETTINGS,
    queryFn: ({ signal }) => call(calendar.sources.$get({ query: range }, { init: { signal } })),
    retry: false,
    refetchInterval: 30_000,
  });

export const useCalendarEvents = (range: CalendarRange) => useQuery(calendarEventsOptions(range));

export const calendarEventOptions = (id: string) =>
  queryOptions({
    queryKey: [...CALENDAR_KEY, 'event', id],
    meta: CALENDAR_SETTINGS,
    queryFn: ({ signal }) => call(calendar[':id'].$get({ param: { id } }, { init: { signal } })),
    retry: false,
  });

export const useCalendarEvent = (id: string | undefined) =>
  useQuery({ ...calendarEventOptions(id ?? ''), enabled: Boolean(id) });

export const useTodoCalendarEvents = (id: string) =>
  useQuery({
    queryKey: [...CALENDAR_KEY, 'todo', id],
    meta: CALENDAR_SETTINGS,
    queryFn: ({ signal }) =>
      call(calendar.todos[':id'].$get({ param: { id } }, { init: { signal } })),
    retry: false,
    enabled: Boolean(id),
  });

/** Every calendar Visor can see, hidden or not, and where new events go. */
const calendarsOptions = {
  queryKey: [...CALENDAR_KEY, 'calendars'],
  meta: CALENDAR_SETTINGS,
  queryFn: ({ signal }: { signal: AbortSignal }) =>
    call(calendar.calendars.$get(undefined, { init: { signal } })),
  retry: false,
} as const;

export const useCalendars = () => useQuery(calendarsOptions);

// Writes an event back whole, as it reads now, with one chat or todo linked to it or taken off.
const linkEvent = async (
  id: string,
  field: 'conversationKeys' | 'todoIds',
  linked: string,
  set: boolean,
) => {
  const {
    id: _id,
    revision,
    createdAt: _created,
    updatedAt: _updated,
    ...event
  } = await call(calendar[':id'].$get({ param: { id } }));

  const links = { ...event.links, [field]: withChat(event.links?.[field], linked, set) };

  return call(calendar[':id'].edit.$post({ param: { id }, json: { ...event, links, revision } }));
};

export const linkEventChat = (id: string, key: string, set: boolean) =>
  linkEvent(id, 'conversationKeys', key, set);

/** Links a todo to an event, or takes it off, by its series, as the event keeps it. */
export const linkEventTodo = (id: string, series: string, set: boolean) =>
  linkEvent(id, 'todoIds', series, set);

type CalendarCommand =
  | { action: 'create'; input: CalendarEventInput }
  | { action: 'google'; input: GoogleEventInput }
  | { action: 'edit'; id: string; revision: number; input: CalendarEventInput }
  | { action: 'delete'; id: string; revision: number };

export const useCalendarAction = () => {
  const client = useQueryClient();

  const mutation = useMutation({
    retry: false,
    mutationFn: async (command: CalendarCommand) => {
      switch (command.action) {
        case 'create':
          return call(calendar.$post({ json: command.input }));
        case 'google':
          return call(calendar['google-events'].$post({ json: command.input }));
        case 'edit':
          return call(
            calendar[':id'].edit.$post({
              param: { id: command.id },
              json: { ...command.input, revision: command.revision },
            }),
          );
        case 'delete':
          return call(
            calendar[':id'].delete.$post({
              param: { id: command.id },
              json: { revision: command.revision },
            }),
          );
      }
    },
    onSettled: () => {
      void client.invalidateQueries({ queryKey: CALENDAR_KEY });
      void refreshDashboard(client);

      return invalidatePlanning(client);
    },
  });

  return { ...mutation, submit: writeAction(mutation.mutateAsync) };
};

/** Sets a Home Assistant event's reminder, kept in Visor, or with `null` goes back to the default. */
export const useExternalReminder = () => {
  const client = useQueryClient();

  return useMutation({
    retry: false,
    mutationFn: (input: ExternalReminder) =>
      call(calendar['external-reminders'].$post({ json: input })),
    onSettled: () => {
      void client.invalidateQueries({ queryKey: CALENDAR_KEY });
      void refreshDashboard(client);
    },
  });
};
