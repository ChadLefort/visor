import { queryOptions, useQuery } from '@tanstack/react-query';
import { linkedProjectKeys, ticketProjectKey } from '@visor/shared/jira/jira-panel';
import type { SettingsValues } from '@visor/shared/settings/settings';
import { preferredWork } from '@visor/shared/todos/todo-list';
import type { Todo, TodoWork } from '@visor/shared/todos/todo-list';
import { call } from '@visor/ui/api';
import { hc } from 'hono/client';

import type { TodosApp } from '~/server/todos/route';
import { useSettings } from '~/web/settings/useSettings';

import { LINKED_PROGRESS_KEY, PROGRESS_KEY } from './progress-cache';

const todos = hc<TodosApp>('/api').todos;

export type TodoState = {
  /**
   * Where its work stands on whichever instance it's on, as the server answers: undefined until
   * it has. `unknown` is an instance it was sent to that doesn't answer, never "not started".
   */
  work?: TodoWork;
  finished?: string;
  project?: string;
};

type JiraProjects = SettingsValues['jiraProjects'];

const todoProject = (todo: Pick<Todo, 'project' | 'ticket'>, jira: JiraProjects) =>
  todo.project ?? (todo.ticket ? jira?.[ticketProjectKey(todo.ticket)]?.[0] : undefined);

// Every open todo's work in one answer, read from this instance's own conversations. It's cheap, so
// it's read again on focus, after every write and gently while the page is open.
const progressOptions = queryOptions({
  queryKey: PROGRESS_KEY,
  queryFn: ({ signal }) => call(todos.progress.$get(undefined, { init: { signal } })),
  staleTime: 1000,
  refetchInterval: 15_000,
  refetchOnWindowFocus: true,
  retry: false,
});

// The other linked instances' answer for the todos whose work may be on one of them, which can
// take a moment, so it's read apart and never holds up the rest.
const linkedOptions = queryOptions({
  queryKey: LINKED_PROGRESS_KEY,
  queryFn: ({ signal }) => call(todos.progress.linked.$get(undefined, { init: { signal } })),
  staleTime: 1000,
  refetchInterval: 15_000,
  refetchOnWindowFocus: true,
  retry: false,
});

const linkedTodo = (todo: Pick<Todo, 'start' | 'asked'>) =>
  Boolean(todo.start?.instance || todo.asked?.length);

const useWork = (list: readonly Todo[]) => {
  const items = useQuery(progressOptions).data?.items;
  const some = list.some(linkedTodo);
  const linked = useQuery({ ...linkedOptions, enabled: some });
  const there = linked.isError ? {} : linked.data?.items;

  return (todo: Todo): TodoWork | undefined => {
    const here = items?.[todo.id];

    if (!here || !linkedTodo(todo)) return here;

    return there ? preferredWork(here, there[todo.id]) : undefined;
  };
};

export const useTodoStates = (list: readonly Todo[]) => {
  const jira = useSettings().data?.settings.jiraProjects;
  const workOf = useWork(list);

  return new Map(
    list.map((todo): [string, TodoState] => {
      const work = workOf(todo);

      return [
        todo.id,
        {
          ...(work ? { work } : {}),
          ...(work?.state === 'finished' && work.on === todo.start?.instance
            ? { finished: work.key }
            : {}),
          project: todoProject(todo, jira),
        },
      ];
    }),
  );
};

/**
 * Whether the answers the filters read have come: where the work stands, which a state filter
 * needs, and the settings that put a ticket's todo under a project, which project grouping and
 * picks need. A failed read of where the work stands can be tried again.
 */
export const useStateAnswers = () => {
  const progress = useQuery(progressOptions);

  return {
    progress: progress.data ? 'ready' : progress.isError ? 'failed' : 'waiting',
    projects: useSettings().data !== undefined,
    retry: () => void progress.refetch(),
  } as const;
};

export const useTicketProjects = () => {
  const settings = useSettings().data?.settings;

  return settings?.jiraEnabled
    ? linkedProjectKeys([settings.jiraBoard, ...(settings.jiraBoards ?? [])])
    : [];
};
