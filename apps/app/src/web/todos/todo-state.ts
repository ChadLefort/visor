import { queryOptions, useQueries } from '@tanstack/react-query';
import { linkedProjectKeys, ticketProjectKey } from '@visor/shared/jira-panel';
import type { SettingsValues } from '@visor/shared/settings';
import {
  type Todo,
  type TodoConversation,
  type TodoProgress,
  todoProgress,
  todoWorkOn,
} from '@visor/shared/todo-list';
import { call } from '@visor/ui/api';
import { hc } from 'hono/client';

import type { TodosApp } from '@/server/todos/route';
import { useSettings } from '@/web/settings/useSettings';

const todos = hc<TodosApp>('/api').todos;

/** Where a to-do's work stands, where it runs and the project it counts under. */
export type TodoState = {
  /** Undefined while the linked instance it runs on hasn't said, or doesn't answer. */
  progress?: TodoProgress;
  /** The linked instance its work is on, when it isn't this one. */
  on?: string;
  /**
   * That instance didn't answer, so where its work stands is unknown: never read it as not
   * started.
   */
  unknown?: true;
  /** Its own project, or else the one its ticket's Jira project starts tickets in. */
  project?: string;
};

type JiraProjects = SettingsValues['jiraProjects'];

/** The project a to-do counts under: its own, or else where its ticket would start. */
const todoProject = (todo: Pick<Todo, 'project' | 'ticket'>, jira: JiraProjects) =>
  todo.project ?? (todo.ticket ? jira?.[ticketProjectKey(todo.ticket)]?.[0] : undefined);

type Remote = ReadonlyMap<string, { progress?: TodoProgress; unknown?: true }>;

/**
 * Every to-do's state at once, by its id: its progress from this instance's conversations, or from
 * `remote` for work on another linked instance, and the project it counts under.
 */
const todoStates = (
  list: readonly Todo[],
  conversations: readonly TodoConversation[],
  remote: Remote,
  jira?: JiraProjects,
) =>
  new Map(
    list.map((todo): [string, TodoState] => {
      const on = todoWorkOn(todo);

      const there = on
        ? (remote.get(todo.id) ?? {})
        : { progress: todoProgress(todo, conversations) };

      return [todo.id, { ...there, ...(on ? { on } : {}), project: todoProject(todo, jira) }];
    }),
  );

const progressOptions = (todo: Todo) =>
  queryOptions({
    queryKey: ['todo-progress', todo.id, todoWorkOn(todo)],
    queryFn: ({ signal }) =>
      call(todos[':id'].progress.$get({ param: { id: todo.id } }, { init: { signal } })),
    refetchInterval: 15_000,
    retry: false,
  });

/**
 * The states of a list of to-dos, read once for the whole list: open ones whose work is on another
 * instance ask it, the rest read `conversations`. The filters and the rows read the same map.
 */
export const useTodoStates = (
  list: readonly Todo[],
  conversations: readonly TodoConversation[],
) => {
  const jira = useSettings().data?.settings.jiraProjects;
  const asked = list.filter((todo) => !todo.completedAt && todoWorkOn(todo));

  const remote = useQueries({
    queries: asked.map(progressOptions),
    combine: (results): Remote =>
      new Map(
        results.map((result, index) => [
          asked[index]?.id ?? '',
          result.isError ? { unknown: true } : { progress: result.data },
        ]),
      ),
  });

  return todoStates(list, conversations, remote, jira);
};

/** The Jira project keys this instance links tickets from, while Jira is on. */
export const useTicketProjects = () => {
  const settings = useSettings().data?.settings;

  return settings?.jiraEnabled
    ? linkedProjectKeys([settings.jiraBoard, ...(settings.jiraBoards ?? [])])
    : [];
};
