import type { QueryClient } from '@tanstack/react-query';
import type { Todo, TodoProgress } from '@visor/shared/todo-list';

// Where to-dos' work stands, as the cache keeps the server's one answer. Apart from reading it, so
// writes to a to-do, which every page can make, refresh it without loading the screens' code.

export const PROGRESS_KEY = ['todo-progress'] as const;

type Progress = { items: Record<string, TodoProgress> };

const NOT_STARTED: TodoProgress = { state: 'not-started' };

/** Where a to-do's work stands as Start just answered, until the next answer for the list. */
export const placeProgress = (client: QueryClient, id: string, progress: TodoProgress) =>
  client.setQueryData<Progress>(PROGRESS_KEY, (answer) =>
    answer ? { ...answer, items: { ...answer.items, [id]: progress } } : answer,
  );

/** Reads every to-do's work again, as after a Start or an edit. */
export const refreshTodoProgress = (client: QueryClient) =>
  client.invalidateQueries({ queryKey: PROGRESS_KEY });

/**
 * A to-do this page has just made counts as not started until the next answer, so its Start shows
 * at once. Only one nothing has started yet; while the page has no answer at all, it waits for one
 * like the rest.
 */
export const startsUnstarted = (client: QueryClient, todo: Todo) => {
  if (todo.started?.length || todo.workflow) return;

  client.setQueryData<Progress>(PROGRESS_KEY, (answer) =>
    answer && !answer.items[todo.id]
      ? { ...answer, items: { ...answer.items, [todo.id]: NOT_STARTED } }
      : answer,
  );
};
