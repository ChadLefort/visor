import { useForm, useSelector } from '@tanstack/react-form';
import type { CalendarEvent, Reminder } from '@visor/shared/calendar/calendar';
import { draftForm, draftProblem } from '@visor/ui/forms/form';
import { useState } from 'react';

import { eventDraft, eventInput, googleInput } from './event-draft';
import { useCalendarAction } from './hooks';

export type EventFormOptions = {
  date: string;
  timeZone: string;
  event?: CalendarEvent;
  reminder: Reminder;
  calendar?: string;
  onClose: () => void;
};

export const useEventForm = ({
  date,
  timeZone,
  event,
  reminder,
  calendar,
  onClose,
}: EventFormOptions) => {
  const [defaults] = useState(() => eventDraft(date, timeZone, event, calendar));
  const actions = useCalendarAction();

  const form = useForm({
    ...draftForm(defaults, (draft) =>
      eventInput(draft) ? undefined : 'Add a title, valid dates and valid links.',
    ),
    onSubmit: async ({ value }) => {
      const input = eventInput(value);
      const google = event ? undefined : googleInput(value);

      if (!input) return;

      await actions.mutateAsync(
        google
          ? { action: 'google', input: google }
          : event
            ? { action: 'edit', id: event.id, revision: event.revision, input }
            : { action: 'create', input },
      );
      onClose();
    },
  });

  const pending = useSelector(form.store, (state) => state.isSubmitting);
  const canSave = useSelector(form.store, (state) => state.canSubmit);

  const problem = useSelector(form.store, (state) =>
    draftProblem(
      state,
      eventInput(state.values) ? undefined : 'Add a title, valid dates and valid links.',
    ),
  );

  return { form, pending, canSave, problem, error: actions.error, reminder };
};

export type EventForm = ReturnType<typeof useEventForm>;
