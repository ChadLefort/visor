import type { QueryClient } from '@tanstack/react-query';
import type { Todo, TodoWork } from '@visor/shared/todo-list';

// Where todos' work stands, as the cache keeps the server's one answer. Apart from reading it, so
// writes to a todo, which every page can make, refresh it without loading the screens' code.

export const PROGRESS_KEY = ['todo-progress'] as const;

type Progress = { items: Record<string, TodoWork> };

const NOT_STARTED: TodoWork = { state: 'not-started' };

/** Where a todo's work stands as Start just answered, until the next answer for the list. */
export const placeProgress = (client: QueryClient, id: string, progress: TodoWork) =>
  client.setQueryData<Progress>(PROGRESS_KEY, (answer) =>
    answer ? { ...answer, items: { ...answer.items, [id]: progress } } : answer,
  );

/** Reads every todo's work again, as after a Start or an edit. */
export const refreshTodoProgress = (client: QueryClient) =>
  client.invalidateQueries({ queryKey: PROGRESS_KEY });

/**
 * A todo this page has just made counts as not started until the next answer, so its Start shows
 * at once. Only one nothing has started or asked another instance about, which no instance can be
 * working on yet; while the page has no answer at all, it waits for one like the rest.
 */
export const startsUnstarted = (client: QueryClient, todo: Todo) => {
  if (todo.started?.length || todo.asked?.length || todo.workflow || todo.start?.instance) return;

  client.setQueryData<Progress>(PROGRESS_KEY, (answer) =>
    answer && !answer.items[todo.id]
      ? { ...answer, items: { ...answer.items, [todo.id]: NOT_STARTED } }
      : answer,
  );
};
