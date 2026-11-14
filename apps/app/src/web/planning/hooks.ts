import type { PlanningSource } from '@visor/shared/planning';
import { linkedTodo } from '@visor/shared/todo-list';
import { errorText } from '@visor/ui/api';

import { useCalendarEvent } from '@/web/calendar/hooks';
import { useDashboardPart } from '@/web/data/dashboard';
import { useTodoLookup } from '@/web/todos/data';

type SourceTitle = { title?: string; error?: string; retry?: () => void };

/** A linked to-do's or event's title: to-dos come with the dashboard, events from the calendar. */
export const useSourceTitle = (source?: PlanningSource): SourceTitle => {
  const carried = useDashboardPart(({ todos }) => todos ?? []).data;
  // One the dashboard doesn't carry, as one done long ago, is asked about by id.
  const found = useTodoLookup(carried, source?.kind === 'todo' ? [source.id] : []);
  const todos = carried && found.settled ? [...carried, ...found.items] : undefined;
  const event = useCalendarEvent(source?.kind === 'event' ? source.id : undefined);

  if (source?.kind === 'todo') {
    const todo = todos && linkedTodo(todos, source.id);

    return { title: todo?.title, error: todos && !todo ? 'To-do unavailable.' : undefined };
  }

  return {
    title: event.data?.title,
    error: event.error ? errorText(event.error) : undefined,
    retry: () => void event.refetch(),
  };
};
