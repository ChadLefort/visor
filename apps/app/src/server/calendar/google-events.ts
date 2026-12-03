import { randomUUID } from 'node:crypto';

import type { Context } from '@earendil-works/chord/context';
import { GoogleEventInputSchema } from '@visor/shared/calendar/calendar-sources';
import type { GoogleEventInput } from '@visor/shared/calendar/calendar-sources';
import { parseRequest, WorkflowControlError } from '@visor/shared/responses';

import type { OwnerPrincipal } from '~/server/auth/principal';
import { googleEventId } from '~/server/google/calendar';
import type { GoogleCalendarClient } from '~/server/google/calendar';

import type { ExternalReminders } from './external-reminders';
import type { CalendarSourcesReader } from './sources';

type GoogleEventsOptions = {
  sources: Pick<CalendarSourcesReader, 'writableGoogle' | 'clear'>;
  client: Pick<GoogleCalendarClient, 'insert'>;
  reminders: Pick<ExternalReminders, 'set'>;
};

export const createGoogleEvents = ({ sources, client, reminders }: GoogleEventsOptions) => ({
  createGoogleEvent: async (input: GoogleEventInput, owner?: OwnerPrincipal, context?: Context) => {
    const fields = parseRequest(GoogleEventInputSchema, input);
    const calendar = await sources.writableGoogle(fields.calendar);

    if (!calendar) {
      throw new WorkflowControlError(
        'invalid-request',
        'Choose a Google calendar Visor can add events to.',
      );
    }

    // Visor names the event, so its reminder is kept before Google has it and a failed save leaves no
    // event behind to look retryable. A reminder for an event that never came is never shown.
    const id = randomUUID().replaceAll('-', '');
    const { time } = fields;

    if (fields.reminder) {
      await reminders.set(
        {
          id: googleEventId(calendar.id, id),
          reminder: fields.reminder,
          at: time.kind === 'timed' ? time.start : time.startDate,
        },
        owner,
        context,
      );
    }

    const event = await client.insert(calendar, fields, id);

    if (!event) throw new Error("Google added the event, but its answer couldn't be read.");

    sources.clear();

    return event;
  },
});

export type GoogleEvents = ReturnType<typeof createGoogleEvents>;
