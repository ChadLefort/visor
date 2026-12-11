import { defineDoc } from '@earendil-works/pi-durable';
import {
  CalendarEventEditSchema,
  CalendarEventInputSchema,
  CalendarRevisionSchema,
} from '@visor/shared/calendar/calendar';
import type { CalendarEvent } from '@visor/shared/calendar/calendar';
import { parseRequest, RequestError } from '@visor/shared/responses';

import type { OwnerPrincipal } from '~/server/auth/principal';
import { LATEST_DOC_OPTIONS } from '~/server/database/document-options';

export type StoredCalendarEvent = CalendarEvent & { owner: OwnerPrincipal };

export const CalendarDoc = defineDoc<{ events: Record<string, StoredCalendarEvent> }>({
  kind: 'durable.calendar',
  version: 1,
  ...LATEST_DOC_OPTIONS,
  initial: () => ({ events: {} }),
});

export const publicCalendarEvent = ({
  id,
  revision,
  title,
  body,
  location,
  time,
  links,
  reminder,
  createdAt,
  updatedAt,
}: StoredCalendarEvent): CalendarEvent => ({
  id,
  revision,
  title,
  body,
  ...(location === undefined ? {} : { location }),
  time:
    time.kind === 'timed'
      ? { kind: 'timed', start: time.start, end: time.end, timeZone: time.timeZone }
      : { kind: 'all-day', startDate: time.startDate, endDate: time.endDate },
  ...(links === undefined
    ? {}
    : {
        links: {
          ...(links.todoIds === undefined ? {} : { todoIds: [...links.todoIds] }),
          ...(links.conversationKeys === undefined
            ? {}
            : { conversationKeys: [...links.conversationKeys] }),
          ...(links.urls === undefined ? {} : { urls: [...links.urls] }),
        },
      }),
  ...(reminder === undefined ? {} : { reminder }),
  createdAt,
  updatedAt,
});

export const parseCalendarEvent = (input: unknown) => parseRequest(CalendarEventInputSchema, input);

export const parseCalendarEventEdit = (input: unknown) =>
  parseRequest(CalendarEventEditSchema, input);

export const parseCalendarRevision = (input: unknown) =>
  parseRequest(CalendarRevisionSchema, input);

export const requireCalendarEvent = (
  event: StoredCalendarEvent | undefined,
  owner: OwnerPrincipal,
  revision?: number,
) => {
  if (!event || event.owner.id !== owner.id) {
    throw new RequestError('invalid-request', 'Calendar event not found.');
  }

  if (revision !== undefined && event.revision !== revision) {
    throw new RequestError('stale', 'The event changed. Refresh before trying again.');
  }

  return event;
};
