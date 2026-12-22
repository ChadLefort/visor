import { useIsMutating, useMutation, useQueryClient } from '@tanstack/react-query';
import { useApp } from '@visor/cli-shared/app/context';
import { useToast } from '@visor/cli-shared/components/Toast';
import { errorMessage } from '@visor/cli-shared/error-message';
import { API_PATHS } from '@visor/shared/api/api-paths';
import { keyPage } from '@visor/shared/navigation/web-shell';
import { instanceRefusal, startLabel, todoInstanceChoices } from '@visor/shared/todos/start-words';
import type { Todo, TodoWork } from '@visor/shared/todos/todo-list';
import { finishedWork, todoStartRefusal } from '@visor/shared/todos/todo-start';

import { todoActions } from '../backend/actions';
import { useProjects } from '../backend/live';
import { answerKey, TODO_START_KEY } from '../backend/query-keys';
import { useInstances } from '../runs/useInstances';
import { useOpenThere } from '../runs/useOpenThere';
import { useRunWorkflows } from '../runs/useRunWorkflows';
import { useOpenStarted } from './useOpenStarted';
import { TODO_WRITES, useTodoCache } from './useTodoWrites';

export const useInstanceName = () => {
  const { others } = useInstances();

  return (url: string) =>
    others.find((other) => other.url === url)?.name ?? URL.parse(url)?.host ?? url;
};

export const useOpenWork = () => {
  const openThere = useOpenThere();
  const nameOf = useInstanceName();

  return (key: string, on: string) => openThere({ url: on, name: nameOf(on) }, keyPage(key));
};

const useRefusal = (todo: Todo) => {
  const projects = useProjects();
  const nameOf = useInstanceName();
  const { self, others, todoSync } = useInstances(todo.project);
  const chosen = todo.start?.instance;

  if (!chosen || chosen === self?.url) {
    return todoStartRefusal(
      todo,
      projects.map(({ path }) => path),
    );
  }

  const choice = todoInstanceChoices(others).find(({ url }) => url === chosen);

  return todoStartRefusal(todo) ?? instanceRefusal(nameOf(chosen), choice, todoSync);
};

export const useStartTodo = (todo: Todo, work: TodoWork | undefined) => {
  const { chats } = useApp();
  const { toast } = useToast();
  const client = useQueryClient();
  const projects = useProjects();
  const workflows = useRunWorkflows(true)?.choices ?? [];
  const { latest, place } = useTodoCache();
  const openStarted = useOpenStarted();
  const openWork = useOpenWork();
  const isStarting = useIsMutating({ mutationKey: TODO_START_KEY }) > 0;

  const { mutate } = useMutation({
    mutationKey: TODO_START_KEY,
    scope: TODO_WRITES,
    mutationFn: () => todoActions(chats).start(latest(todo)),
    onSuccess: async ({ todo: started, key, on }) => {
      place({ id: started.id, todo: started, before: todo });

      if (on) await openWork(key, on);
      else openStarted(key, started.title);
    },
    onError: (error) => toast(`Couldn't start the todo. ${errorMessage(error)}`, 'error'),
    onSettled: () => client.invalidateQueries({ queryKey: answerKey(API_PATHS.todoProgress) }),
  });

  return {
    label: startLabel(todo, projects, workflows, finishedWork(todo, work)),
    refusal: useRefusal(todo),
    isStarting,
    start: () => {
      if (client.isMutating({ mutationKey: TODO_START_KEY }) === 0) mutate();
    },
  };
};
