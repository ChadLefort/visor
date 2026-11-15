import { DEFAULT_REMINDER } from '@visor/shared/calendar';
import type { Cron } from '@visor/shared/crons';
import { type FC, lazy, Suspense, useState } from 'react';

import { useSelectedTicket } from '@/web/router/workspace-state';
import { useTodosWith } from '@/web/todos/data';

import type { CalendarItem } from './calendar-items';
import { CalendarEventDialog } from './CalendarEventDialog';
import { CalendarNotices } from './CalendarNotices';
import { CalendarView } from './CalendarView';
import { useCalendarData } from './useCalendarData';
import './assets/calendar.css';

// The dialogs an item opens load when one first does, keeping the page's first load under budget.
const TodoEditor = lazy(() =>
  import('@/web/todos/TodoEditor').then((module) => ({ default: module.TodoEditor })),
);

const CronDetails = lazy(() =>
  import('@/web/crons/CronDetails').then((module) => ({ default: module.CronDetails })),
);

const ExternalEventDetails = lazy(() =>
  import('./ExternalEventDetails').then((module) => ({ default: module.ExternalEventDetails })),
);

const useCalendarSelection = (change: ReturnType<typeof useCalendarData>['change']) => {
  const [, selectConversation] = useSelectedTicket();
  const [cron, setCron] = useState<Cron>();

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
        change({ todo: item.todo.id });
        break;
      case 'snoozed':
        selectConversation(item.conversation.key);
        break;
      case 'run':
        setCron(item.cron);
        break;
    }
  };

  return { cron, closeCron: () => setCron(undefined), open, selectConversation };
};

type ExternalDetailsProps = { calendar: ReturnType<typeof useCalendarData> };

// A Home Assistant or Google event the address names, read-only.
const ExternalDetails: FC<ExternalDetailsProps> = ({ calendar }) => {
  const reminder = calendar.events.data?.reminder ?? DEFAULT_REMINDER;
  const { home, google, timeZone, change } = calendar;
  const { lookOf } = calendar;

  if (google)
    return (
      <ExternalEventDetails
        key={google.id}
        event={google}
        source="google"
        look={lookOf('google', google.calendar)}
        timeZone={timeZone}
        reminder={reminder}
        onClose={() => change({ google: undefined })}
      />
    );

  return (
    home && (
      <ExternalEventDetails
        key={home.id}
        event={home}
        source="home-assistant"
        look={lookOf('home-assistant', home.calendar)}
        timeZone={timeZone}
        reminder={reminder}
        onClose={() => change({ home: undefined })}
      />
    )
  );
};

export const CalendarPage: FC = () => {
  const calendar = useCalendarData();

  const { cron, closeCron, open, selectConversation } = useCalendarSelection(calendar.change);

  // A to-do opened by its address that the dashboard doesn't carry is asked about by id.
  const todo = useTodosWith(
    calendar.dashboard.data?.todos,
    calendar.search.todo ? [calendar.search.todo] : [],
  ).find((item) => item.id === calendar.search.todo);

  const [creating, setCreating] = useState(false);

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
        loading={calendar.events.isPending || calendar.dashboard.isPending}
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
        {cron && (
          <CronDetails
            cron={calendar.dashboard.data?.crons?.find((item) => item.id === cron.id) ?? cron}
            onClose={closeCron}
          />
        )}
      </Suspense>
    </section>
  );
};
