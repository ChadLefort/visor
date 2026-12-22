import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { displayTime } from '@visor/shared/time/display-time';
import { eventSearch } from '@visor/shared/todos/event-search';
import type { LinkedPlanning as Planning } from '@visor/shared/todos/planning';
import { errorText } from '@visor/ui/api';
import { ErrorNotice } from '@visor/ui/feedback/ErrorNotice';
import { CalendarDays, Check, ChevronRight, ListTodo } from 'lucide-react';
import type { FC } from 'react';
import { Button } from 'react-aria-components';

import { planningOptions } from './queries';

import './assets/planning.css';

const PlanningLinks: FC<Planning> = ({ todos, events }) => (
  <ul className="planning-links">
    {todos.map((todo) => (
      <li key={todo.id}>
        {todo.completed ? <Check size={16} /> : <ListTodo size={16} />}
        <Link to="/todos" search={{ todo: todo.id }}>
          {todo.title}
        </Link>
        <span className="muted">
          {todo.completed ? 'Done' : todo.dueAt ? displayTime(todo.dueAt) : 'No due date'}
        </span>
      </li>
    ))}
    {events.map((event) => (
      <li key={event.id}>
        <CalendarDays size={16} />
        <Link to="/calendar" search={eventSearch(event)}>
          {event.title}
        </Link>
        <span className="muted">
          {event.allDay ? `${event.start} · All day` : displayTime(event.start)}
        </span>
      </li>
    ))}
  </ul>
);

type LinkedPlanningProps = { conversation: string };

export const LinkedPlanning: FC<LinkedPlanningProps> = ({ conversation }) => {
  const linked = useQuery(planningOptions(conversation));

  if (!linked.error && !linked.data?.todos.length && !linked.data?.events.length) return null;

  return (
    <details className="context-section context-disclosure" open data-details-section="planning">
      <summary className="section-title">
        <ListTodo size={15} />
        <h2>Todos and events</h2>
        <ChevronRight size={14} />
      </summary>
      {linked.error ? (
        <>
          <ErrorNotice>{errorText(linked.error)}</ErrorNotice>
          <Button className="button button-small" onPress={() => void linked.refetch()}>
            Try again
          </Button>
        </>
      ) : (
        linked.data && <PlanningLinks {...linked.data} />
      )}
    </details>
  );
};
