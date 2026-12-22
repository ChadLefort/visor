import { infiniteQueryOptions, useQueries } from '@tanstack/react-query';
import type { InfiniteData, QueryClient } from '@tanstack/react-query';
import type { Dashboard } from '@visor/shared/home/dashboard';
import { withPlacedTodo } from '@visor/shared/todos/placed-todo';
import type { PlacedTodo } from '@visor/shared/todos/placed-todo';
import { TODO_LOOKUP_MAX } from '@visor/shared/todos/todo-list';
import type { Todo, TodoPage } from '@visor/shared/todos/todo-list';
import { call } from '@visor/ui/api';
import { hc } from 'hono/client';

import type { TodosApp } from '~/server/todos/route';
import { chunkIds } from '~/web/data/lookups';
import { DASHBOARD_KEY } from '~/web/data/query-keys';
import { updateDashboard } from '~/web/data/update-dashboard';

const todos = hc<TodosApp>('/api').todos;

/** Every todo read beside the dashboard, its completed pages and look-ups, sits under this. */
export const TODOS_KEY = ['todos'] as const;

const TODOS_DONE_KEY = ['todos', 'done'] as const;

type DonePages = InfiniteData<TodoPage, string>;

export const doneTodosOptions = infiniteQueryOptions({
  queryKey: TODOS_DONE_KEY,
  queryFn: ({ pageParam, signal }) =>
    call(todos.done.$get({ query: pageParam ? { cursor: pageParam } : {} }, { init: { signal } })),
  initialPageParam: '',
  getNextPageParam: (page: TodoPage) => page.next,
});

/**
 * The todos among `ids` the dashboard doesn't carry, read by id a few dozen at a time, open or
 * completed; one the answer leaves out was deleted. `settled` says every part has answered, so a
 * caller that forgets something for a todo that's gone can tell gone from not asked yet.
 */
export const useTodoLookup = (
  carried: readonly Pick<Todo, 'id'>[] | undefined,
  ids: readonly string[],
) => {
  const listed = new Set((carried ?? []).map((todo) => todo.id));

  const chunks = carried
    ? chunkIds(
        ids.filter((id) => !listed.has(id)),
        TODO_LOOKUP_MAX,
      )
    : [];

  return useQueries({
    queries: chunks.map((chunk) => ({
      queryKey: [...TODOS_KEY, 'lookup', ...chunk],
      queryFn: ({ signal }: { signal: AbortSignal }) =>
        call(todos.lookup.$get({ query: { ids: chunk } }, { init: { signal } })),
    })),
    combine: (results) => ({
      items: results.flatMap((result) => result.data?.items ?? []),
      settled: Boolean(carried) && results.every((result) => result.isSuccess),
    }),
  });
};

export const useTodosWith = <T extends Pick<Todo, 'id'>>(
  carried: readonly T[] | undefined,
  ids: readonly string[],
) => [...(carried ?? []), ...useTodoLookup(carried, ids).items];

export const cachedTodo = (client: QueryClient, dashboard: Dashboard | undefined, id: string) =>
  dashboard?.todos?.find((todo) => todo.id === id) ??
  client
    .getQueryData<DonePages>(TODOS_DONE_KEY)
    ?.pages.flatMap((page) => page.items)
    .find((todo) => todo.id === id);

// Every page loses the todo, or the page that lists it takes the new copy; one no page lists yet
// goes first on the first page while it's completed.
const intoPages = (pages: DonePages, todo: Todo | undefined, id: string): DonePages => {
  const listed = pages.pages.some((page) => page.items.some((item) => item.id === id));

  return {
    ...pages,
    pages: pages.pages.map((page, index) => {
      if (!todo?.completedAt) {
        return { ...page, items: page.items.filter((item) => item.id !== id) };
      }

      if (listed) {
        return { ...page, items: page.items.map((item) => (item.id === id ? todo : item)) };
      }

      return index === 0 ? { ...page, items: [todo, ...page.items] } : page;
    }),
  };
};

export const placeTodo = (client: QueryClient, placed: PlacedTodo) => {
  updateDashboard(client, (dashboard) => withPlacedTodo(dashboard, placed, Date.now()));
  client.setQueryData<DonePages>(
    TODOS_DONE_KEY,
    (pages) => pages && intoPages(pages, placed.todo, placed.id),
  );
  // Look-ups by id are read again rather than written, so one opened by its address is current.
  void client.invalidateQueries({ queryKey: [...TODOS_KEY, 'lookup'] });
};

export const currentTodo = async (client: QueryClient, id: string) => {
  const listed = client
    .getQueryData<Dashboard>(DASHBOARD_KEY)
    ?.todos?.find((todo) => todo.id === id);

  if (listed) return listed;

  const { items } = await call(todos.lookup.$get({ query: { ids: [id] } }));

  return items.find((todo) => todo.id === id);
};
