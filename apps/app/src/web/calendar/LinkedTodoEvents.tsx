import { fromDate, getLocalTimeZone, toCalendarDate } from '@internationalized/date';
import { Link } from '@tanstack/react-router';
import { errorText } from '@visor/ui/api';
import { Button } from '@visor/ui/controls';
import { ErrorNotice } from '@visor/ui/ErrorNotice';
import { CalendarDays } from 'lucide-react';
import type { FC } from 'react';

import { useTodoCalendarEvents } from './hooks';

export const LinkedTodoEvents: FC<{ todoId: string }> = ({ todoId }) => {
  const events = useTodoCalendarEvents(todoId);

  if (events.error)
    return (
      <div>
        <ErrorNotice>{errorText(events.error)}</ErrorNotice>
        <Button className="button button-quiet" onPress={() => void events.refetch()}>
          Retry linked events
        </Button>
      </div>
    );

  if (!events.data?.length) return null;

  return (
    <div className="filter-chips" role="group" aria-label="Calendar events">
      {events.data.map((event) => (
        <Link
          key={event.id}
          className="filter-chip property-chip"
          to="/calendar"
          search={{
            event: event.id,
            date:
              event.time.kind === 'all-day'
                ? event.time.startDate
                : toCalendarDate(
                    fromDate(new Date(event.time.start), getLocalTimeZone()),
                  ).toString(),
          }}
        >
          <CalendarDays size={15} aria-hidden="true" />
          <span>{event.title}</span>
        </Link>
      ))}
    </div>
  );
};
