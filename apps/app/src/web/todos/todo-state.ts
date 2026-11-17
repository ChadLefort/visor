import { queryOptions, useQuery } from '@tanstack/react-query';
import { linkedProjectKeys, ticketProjectKey } from '@visor/shared/jira-panel';
import type { SettingsValues } from '@visor/shared/settings';
import { preferredWork, type Todo, type TodoWork } from '@visor/shared/todo-list';
import { call } from '@visor/ui/api';
import { hc } from 'hono/client';

import type { TodosApp } from '@/server/todos/route';
import { useSettings } from '@/web/settings/useSettings';

import { LINKED_PROGRESS_KEY, PROGRESS_KEY } from './progress-cache';

const todos = hc<TodosApp>('/api').todos;

/** Where a todo's work stands, whether it ran before, and the project it counts under. */
export type TodoState = {
  /**
   * Where its work stands on whichever instance it's on, as the server answers: undefined until
   * it has. `unknown` is an instance it was sent to that doesn't answer, never "not started".
   */
  work?: TodoWork;
  /** The finished run a press now opens, or for a chat follows on from, as the server says. */
  finished?: string;
  /** Its own project, or else the one its ticket's Jira project starts tickets in. */
  project?: string;
};

type JiraProjects = SettingsValues['jiraProjects'];

/** The project a todo counts under: its own, or else where its ticket would start. */
const todoProject = (todo: Pick<Todo, 'project' | 'ticket'>, jira: JiraProjects) =>
  todo.project ?? (todo.ticket ? jira?.[ticketProjectKey(todo.ticket)]?.[0] : undefined);

// Every open todo's work in one answer, read from this instance's own conversations. It's cheap, so
// it's read again on focus, after every write and gently while the page is open.
const progressOptions = queryOptions({
  queryKey: PROGRESS_KEY,
  queryFn: ({ signal }) => call(todos.progress.$get(undefined, { init: { signal } })),
  staleTime: 1_000,
  refetchInterval: 15_000,
  refetchOnWindowFocus: true,
  retry: false,
});

// The other linked instances' answer for the todos whose work may be on one of them, which can
// take a moment, so it's read apart and never holds up the rest.
const linkedOptions = queryOptions({
  queryKey: LINKED_PROGRESS_KEY,
  queryFn: ({ signal }) => call(todos.progress.linked.$get(undefined, { init: { signal } })),
  staleTime: 1_000,
  refetchInterval: 15_000,
  refetchOnWindowFocus: true,
  retry: false,
});

/** Whether a todo's work may be on another linked instance: one is chosen, or one was asked. */
const linkedTodo = (todo: Pick<Todo, 'start' | 'asked'>) =>
  Boolean(todo.start?.instance || todo.asked?.length);

/**
 * A todo's work from this instance's answer, and for one whose work may be elsewhere, the other
 * instances' too: undefined until both have come.
 */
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

/**
 * The states of a list of todos, from one answer for the whole list: the rows, their chips and
 * the filters read the same map, by each todo's id.
 */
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
          // A finished run opens, or a chat follows on, where Start now runs it.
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

/** The Jira project keys this instance links tickets from, while Jira is on. */
export const useTicketProjects = () => {
  const settings = useSettings().data?.settings;

  return settings?.jiraEnabled
    ? linkedProjectKeys([settings.jiraBoard, ...(settings.jiraBoards ?? [])])
    : [];
};
