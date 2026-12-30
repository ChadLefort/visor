import { DEFAULT_REMINDER } from '@visor/shared/calendar/calendar';
import { lazy, Suspense, useState } from 'react';
import type { FC } from 'react';

import { useSelectedTicket } from '~/web/router/workspace-state';
import { useTodosWith } from '~/web/todos/data';

import type { CalendarItem } from './calendar-items';
import { CalendarEventDialog } from './CalendarEventDialog';
import { CalendarNotices } from './CalendarNotices';
import { CalendarView } from './CalendarView';
import { useCalendarData } from './useCalendarData';
import './assets/calendar.css';

const TodoEditor = lazy(() =>
  import('~/web/todos/TodoEditor').then((module) => ({ default: module.TodoEditor })),
);

const CronDetails = lazy(() =>
  import('~/web/crons/CronDetails').then((module) => ({ default: module.CronDetails })),
);

const ExternalEventDetails = lazy(() =>
  import('./ExternalEventDetails').then((module) => ({ default: module.ExternalEventDetails })),
);

const useCalendarSelection = (change: ReturnType<typeof useCalendarData>['change']) => {
  const [, selectConversation] = useSelectedTicket();
  const [cron, setCron] = useState<string>();

  const open = (item: CalendarItem) => {
    switch (item.kind) {
      case 'event':
        change({ event: item.event.id });
        break;
      case 'home':
        change({ home: item.event.id });
        break;
      case 'google':
        change({ google: item.event.id });
        break;
      case 'todo':
        change({ todo: item.todo });
        break;
      case 'snoozed':
        selectConversation(item.chat);
        break;
      case 'run':
        setCron(item.cron);
        break;
    }
  };

  return { cron, closeCron: () => setCron(undefined), open, selectConversation };
};

type ExternalDetailsProps = { calendar: ReturnType<typeof useCalendarData> };

const ExternalDetails: FC<ExternalDetailsProps> = ({ calendar }) => {
  const { home, google, timeZone, change, lookOf } = calendar;
  const event = google ?? home;
  const source = google ? 'google' : 'home-assistant';

  return (
    event && (
      <ExternalEventDetails
        key={event.id}
        event={event}
        source={source}
        look={lookOf(source, event.calendar)}
        timeZone={timeZone}
        reminder={calendar.events.data?.reminder ?? DEFAULT_REMINDER}
        onClose={() => change(google ? { google: undefined } : { home: undefined })}
      />
    )
  );
};

export const CalendarPage: FC = () => {
  const calendar = useCalendarData();

  const { cron, closeCron, open, selectConversation } = useCalendarSelection(calendar.change);

  const todo = useTodosWith(
    calendar.dashboard.data?.todos,
    calendar.search.todo ? [calendar.search.todo] : [],
  ).find((item) => item.id === calendar.search.todo);

  const [creating, setCreating] = useState(false);
  const shownCron = calendar.dashboard.data?.crons?.find((item) => item.id === cron);

  return (
    <section className="calendar-page" aria-label="Calendar">
      <CalendarNotices {...calendar} />
      <CalendarView
        date={calendar.date}
        view={calendar.view}
        timeZone={calendar.timeZone}
        items={calendar.items}
        onDate={(next) => calendar.change({ date: next })}
        onView={(next) => calendar.change({ view: next })}
        onOpen={open}
        onCreate={() => setCreating(true)}
        calendars={calendar.filterCalendars}
        schedules={calendar.schedules}
        loading={calendar.events.isPending || calendar.planned.isPending}
      />
      <Suspense fallback={null}>
        <CalendarEventDialog
          calendar={calendar}
          creating={creating}
          onCreatingChange={setCreating}
        />
        <ExternalDetails calendar={calendar} />
        {todo && (
          <TodoEditor
            key={todo.id}
            todo={todo}
            onClose={() => calendar.change({ todo: undefined })}
            onSelect={selectConversation}
          />
        )}
        {shownCron && <CronDetails cron={shownCron} onClose={closeCron} />}
      </Suspense>
    </section>
  );
};
