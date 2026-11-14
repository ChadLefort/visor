import {
  type InfiniteData,
  infiniteQueryOptions,
  type QueryClient,
  useQueries,
  useQueryClient,
} from '@tanstack/react-query';
import type { Dashboard } from '@visor/shared/dashboard';
import { recentTodo, type Todo, TODO_LOOKUP_MAX, type TodoPage } from '@visor/shared/todo-list';
import { call } from '@visor/ui/api';
import { hc } from 'hono/client';
import { useEffect, useRef } from 'react';

import type { TodosApp } from '@/server/todos/route';
import { DASHBOARD_KEY } from '@/web/data/query-keys';
import { updateDashboard } from '@/web/data/update-dashboard';

const todos = hc<TodosApp>('/api').todos;

/** Every to-do read beside the dashboard, its completed pages and look-ups, sits under this. */
export const TODOS_KEY = ['todos'] as const;

/** Completed to-dos, the latest first, a page at a time. */
export const TODOS_DONE_KEY = ['todos', 'done'] as const;

type DonePages = InfiniteData<TodoPage, string>;

export const doneTodosOptions = infiniteQueryOptions({
  queryKey: TODOS_DONE_KEY,
  queryFn: ({ pageParam, signal }) =>
    call(todos.done.$get({ query: pageParam ? { cursor: pageParam } : {} }, { init: { signal } })),
  // The first page has no cursor.
  initialPageParam: '',
  getNextPageParam: (page: TodoPage) => page.next,
});

/**
 * The to-dos among `ids` the dashboard doesn't carry, read by id a few dozen at a time, open or
 * completed; one the answer leaves out was deleted. `settled` says every part has answered, so a
 * caller that forgets something for a to-do that's gone can tell gone from not asked yet.
 */
export const useTodoLookup = (
  carried: readonly Pick<Todo, 'id'>[] | undefined,
  ids: readonly string[],
) => {
  const listed = new Set((carried ?? []).map((todo) => todo.id));
  const missing = carried ? [...new Set(ids)].filter((id) => !listed.has(id)).sort() : [];
  const chunks: string[][] = [];

  for (let start = 0; start < missing.length; start += TODO_LOOKUP_MAX)
    chunks.push(missing.slice(start, start + TODO_LOOKUP_MAX));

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

/** The dashboard's to-dos, with the ones among `ids` it doesn't carry after them. */
export const useTodosWith = <T extends Pick<Todo, 'id'>>(
  carried: readonly T[] | undefined,
  ids: readonly string[],
) => [...(carried ?? []), ...useTodoLookup(carried, ids).items];

/** Reads the completed pages and look-ups again when the dashboard's count of done ones changes. */
export const useTodosRefresh = (doneTodos: number | undefined) => {
  const client = useQueryClient();
  const seen = useRef(doneTodos);

  useEffect(() => {
    if (doneTodos === undefined || seen.current === doneTodos) return;

    seen.current = doneTodos;
    void client.invalidateQueries({ queryKey: TODOS_KEY });
  }, [client, doneTodos]);
};

/** A to-do the page has read, from the dashboard or a completed page. */
export const cachedTodo = (client: QueryClient, dashboard: Dashboard | undefined, id: string) =>
  dashboard?.todos?.find((todo) => todo.id === id) ??
  client
    .getQueryData<DonePages>(TODOS_DONE_KEY)
    ?.pages.flatMap((page) => page.items)
    .find((todo) => todo.id === id);

// Every page loses the to-do, or the page that lists it takes the new copy; one no page lists yet
// goes first on the first page while it's completed.
const intoPages = (pages: DonePages, todo: Todo | undefined, id: string): DonePages => {
  const listed = pages.pages.some((page) => page.items.some((item) => item.id === id));

  return {
    ...pages,
    pages: pages.pages.map((page, index) => {
      if (!todo?.completedAt)
        return { ...page, items: page.items.filter((item) => item.id !== id) };

      if (listed)
        return { ...page, items: page.items.map((item) => (item.id === id ? todo : item)) };

      return index === 0 ? { ...page, items: [todo, ...page.items] } : page;
    }),
  };
};

// What the dashboard shows of one to-do: carried while open or done in the last week, else left
// to the completed pages. A revision already listed, as the stream may bring first, stays.
const intoDashboard = (
  dashboard: Dashboard,
  { id, todo, before }: Placed,
  now: number,
): Dashboard => {
  const list = dashboard.todos ?? [];
  const current = list.find((item) => item.id === id);

  if (todo && current && current.revision >= todo.revision) return dashboard;

  const step = (todo?.completedAt ? 1 : 0) - (before?.completedAt ? 1 : 0);
  const carried = todo && recentTodo(todo, now);
  const others = list.filter((item) => item.id !== id);

  return {
    ...dashboard,
    todos: carried
      ? current
        ? list.map((item) => (item.id === id ? todo : item))
        : [...others, todo]
      : others,
    doneTodos: dashboard.doneTodos + step,
  };
};

type Placed = {
  id: string;
  /** What the backend answered, or nothing once it's deleted. */
  todo?: Todo;
  /** The to-do as the page showed it before, for the count of completed ones. */
  before?: Pick<Todo, 'completedAt'>;
};

/**
 * Writes what the backend answered about one to-do, or that it's deleted, into the dashboard and the
 * completed pages, each by its exact key, keeping the count of completed ones in step.
 */
export const placeTodo = (client: QueryClient, placed: Placed) => {
  updateDashboard(client, (dashboard) => intoDashboard(dashboard, placed, Date.now()));
  client.setQueryData<DonePages>(
    TODOS_DONE_KEY,
    (pages) => pages && intoPages(pages, placed.todo, placed.id),
  );
  // Look-ups by id are read again rather than written, so one opened by its address is current.
  void client.invalidateQueries({ queryKey: [...TODOS_KEY, 'lookup'] });
};

/**
 * A to-do as the backend has it now, to write it back whole: the dashboard's, which its stream
 * keeps current, or else read by id, as one completed long ago. Undefined once it's deleted.
 */
export const currentTodo = async (client: QueryClient, id: string) => {
  const listed = client
    .getQueryData<Dashboard>(DASHBOARD_KEY)
    ?.todos?.find((todo) => todo.id === id);

  if (listed) return listed;

  const { items } = await call(todos.lookup.$get({ query: { ids: [id] } }));

  return items.find((todo) => todo.id === id);
};
