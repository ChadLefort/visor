import { DEFAULT_REMINDER } from '@visor/shared/calendar';
import type { FC } from 'react';

import { EventEditor } from './EventEditor';
import { useCalendars } from './hooks';
import type { useCalendarData } from './useCalendarData';

type CalendarEventDialogProps = {
  calendar: ReturnType<typeof useCalendarData>;
  creating: boolean;
  onCreatingChange: (creating: boolean) => void;
};

// A new event, or the one the address names, open in the same editable dialog.
export const CalendarEventDialog: FC<CalendarEventDialogProps> = ({
  calendar,
  creating,
  onCreatingChange,
}) => {
  const event = creating || !calendar.search.event ? undefined : calendar.selected.data;
  const calendars = useCalendars();

  if (!creating && !event) return null;

  const close = () => {
    if (creating) {
      onCreatingChange(false);
    } else {
      calendar.change({ event: undefined });
    }
  };

  return (
    <EventEditor
      key={event?.id ?? 'new'}
      event={event}
      date={calendar.date.toString()}
      timeZone={calendar.timeZone}
      reminder={calendar.events.data?.reminder ?? DEFAULT_REMINDER}
      calendar={calendars.data?.newEvents}
      todos={calendar.todos}
      conversations={calendar.conversations}
      onClose={close}
    />
  );
};
