import { useQuery } from '@tanstack/react-query';
import { useApp } from '@visor/cli-shared/app/context';
import { TodoWorkSchema } from '@visor/shared/todos/todo-list';
import type { Todo } from '@visor/shared/todos/todo-list';
import { mayWorkElsewhere, todoWork } from '@visor/shared/todos/todo-start';
import * as z from 'zod/mini';

export const TODO_PROGRESS = ['chat', 'todo-progress'] as const;

const EVERY = 15_000;

const ProgressSchema = z.object({ items: z.record(z.string(), TodoWorkSchema) });

const useProgress = (path: string, wanted: boolean) => {
  const { chats } = useApp();

  return useQuery({
    queryKey: [...TODO_PROGRESS, path],
    queryFn: ({ signal }) => chats.get(path, ProgressSchema, signal),
    enabled: wanted,
    staleTime: 1000,
    refetchInterval: EVERY,
    retry: false,
  });
};

export const useTodoWork = (todos: readonly Todo[]) => {
  const here = useProgress('/api/todos/progress', todos.length > 0).data?.items;
  const linked = useProgress('/api/todos/progress/linked', todos.some(mayWorkElsewhere));
  const there = linked.isError ? {} : linked.data?.items;

  return (todo: Todo) => todoWork(todo, { here, there });
};
