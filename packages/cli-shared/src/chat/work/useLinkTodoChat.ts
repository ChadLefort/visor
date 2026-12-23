import { useApp } from '@visor/cli-shared/app/context';
import { useRun } from '@visor/cli-shared/hooks/useRun';
import { API_PATHS } from '@visor/shared/api/api-paths';
import { withQuery } from '@visor/shared/api/route-path';
import { withChat } from '@visor/shared/todos/planning-links';
import { TodoSchema } from '@visor/shared/todos/todo-list';
import * as z from 'zod/mini';

import { LINKED_THROUGH } from '../backend/actions';
import { useTodos } from '../backend/live';
import { useTodoWrites } from './useTodoWrites';

const FoundSchema = z.object({ items: z.array(TodoSchema) });

export const useLinkTodoChat = () => {
  const { chats } = useApp();
  const run = useRun();
  const todos = useTodos();
  const { change } = useTodoWrites();

  const find = async (id: string) =>
    todos.find((todo) => todo.id === id) ??
    (await chats.get(withQuery(API_PATHS.findTodos, { ids: id }), FoundSchema)).items.find(
      (todo) => todo.id === id,
    );

  return (id: string, chat: string, set: boolean) =>
    run(async () => {
      const todo = await find(id);

      if (!todo) throw new Error('That todo is no longer listed.');

      const { conversationKeys = [] } = todo;

      if (!set && !conversationKeys.includes(chat)) throw new Error(LINKED_THROUGH);

      change(todo, { conversationKeys: withChat(conversationKeys, chat, set) });
    });
};
