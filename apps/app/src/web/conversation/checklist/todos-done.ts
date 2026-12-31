import type { ConversationTodo } from '@visor/shared/todos/todos';

export const todosDone = (todos: readonly ConversationTodo[]) =>
  todos.filter((todo) => todo.status === 'completed');
