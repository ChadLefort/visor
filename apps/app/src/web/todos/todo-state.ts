import { type QueryClient, queryOptions, useQuery } from '@tanstack/react-query';
import { linkedProjectKeys, ticketProjectKey } from '@visor/shared/jira-panel';
import type { SettingsValues } from '@visor/shared/settings';
import type { Todo, TodoWork } from '@visor/shared/todo-list';
import { call } from '@visor/ui/api';
import { hc } from 'hono/client';

import type { TodosApp } from '@/server/todos/route';
import { useSettings } from '@/web/settings/useSettings';

const todos = hc<TodosApp>('/api').todos;

/** Where a to-do's work stands, whether it ran before, and the project it counts under. */
export type TodoState = {
  /**
   * Where its work stands on whichever instance it's on, as the server answers: undefined until
   * it has. `unknown` is an instance it was sent to that doesn't answer, never "not started".
   */
  work?: TodoWork;
  /** Start ran it before, here or by asking another instance, and nothing of it is going now. */
  ranBefore: boolean;
  /** Its own project, or else the one its ticket's Jira project starts tickets in. */
  project?: string;
};

type JiraProjects = SettingsValues['jiraProjects'];

/** The project a to-do counts under: its own, or else where its ticket would start. */
const todoProject = (todo: Pick<Todo, 'project' | 'ticket'>, jira: JiraProjects) =>
  todo.project ?? (todo.ticket ? jira?.[ticketProjectKey(todo.ticket)]?.[0] : undefined);

const PROGRESS_KEY = ['todo-progress'] as const;

const NOT_STARTED: TodoWork = { state: 'not-started' };

// Every open to-do's work in one answer, which the server keeps a few seconds.
const progressOptions = queryOptions({
  queryKey: PROGRESS_KEY,
  queryFn: ({ signal }) => call(todos.progress.$get(undefined, { init: { signal } })),
  staleTime: 5_000,
  refetchInterval: 15_000,
  refetchOnWindowFocus: true,
  retry: false,
});

/** Reads every to-do's work again, as after a Start or an edit. */
export const refreshTodoProgress = (client: QueryClient) =>
  client.invalidateQueries({ queryKey: PROGRESS_KEY });

/**
 * A to-do this page has just made counts as not started until the next answer, so its Start shows
 * at once. Only one nothing has started or asked another instance about, which no instance can be
 * working on yet; while the page has no answer at all, it waits for one like the rest.
 */
export const startsUnstarted = (client: QueryClient, todo: Todo) => {
  if (todo.started?.length || todo.asked?.length || todo.workflow || todo.start?.instance) return;

  client.setQueryData(progressOptions.queryKey, (answer) =>
    answer && !answer.items[todo.id]
      ? { ...answer, items: { ...answer.items, [todo.id]: NOT_STARTED } }
      : answer,
  );
};

/**
 * The states of a list of to-dos, from one answer for the whole list: the rows, their chips and
 * the filters read the same map, by each to-do's id.
 */
export const useTodoStates = (list: readonly Todo[]) => {
  const jira = useSettings().data?.settings.jiraProjects;
  const items = useQuery(progressOptions).data?.items;

  return new Map(
    list.map((todo): [string, TodoState] => {
      const work = items?.[todo.id];
      const ran = Boolean(todo.started?.length || todo.asked?.length);

      return [
        todo.id,
        {
          ...(work ? { work } : {}),
          ranBefore: ran && work?.state === 'not-started',
          project: todoProject(todo, jira),
        },
      ];
    }),
  );
};

/** The Jira project keys this instance links tickets from, while Jira is on. */
export const useTicketProjects = () => {
  const settings = useSettings().data?.settings;

  return settings?.jiraEnabled
    ? linkedProjectKeys([settings.jiraBoard, ...(settings.jiraBoards ?? [])])
    : [];
};
