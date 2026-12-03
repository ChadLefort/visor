import { defineDoc } from '@earendil-works/pi-durable';
import {
  CalendarEventEditSchema,
  CalendarEventInputSchema,
  CalendarEventSchema,
  CalendarRevisionSchema,
} from '@visor/shared/calendar/calendar';
import type { CalendarEvent } from '@visor/shared/calendar/calendar';
import { parseRequest, WorkflowControlError } from '@visor/shared/responses';

import type { OwnerPrincipal } from '~/server/auth/principal';
import { LATEST_DOC_OPTIONS } from '~/server/database/document-options';

export type StoredCalendarEvent = CalendarEvent & { owner: OwnerPrincipal };

export const CalendarDoc = defineDoc<{ events: Record<string, StoredCalendarEvent> }>({
  kind: 'durable.calendar',
  version: 1,
  ...LATEST_DOC_OPTIONS,
  initial: () => ({ events: {} }),
});

// Parsing makes nested values independent of a transaction's document proxies.
export const publicCalendarEvent = ({
  owner: _owner,
  ...event
}: StoredCalendarEvent): CalendarEvent => CalendarEventSchema.parse(event);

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
    throw new WorkflowControlError('invalid-request', 'Calendar event not found.');
  }

  if (revision !== undefined && event.revision !== revision) {
    throw new WorkflowControlError('stale', 'The event changed. Refresh before trying again.');
  }

  return event;
};
