import { icons } from '@visor/cli-shared/theme/icons';
import type { ConversationTodo } from '@visor/shared/todos/todos';

export const TODO_MARKS = {
  completed: { mark: icons.checkmark, color: 'success', text: 'secondary' },
  in_progress: { mark: icons.circleFilled, color: 'info', text: 'text' },
  pending: { mark: icons.circle, color: 'muted', text: 'text' },
} as const;

const ORDER = ['in_progress', 'pending', 'completed'] as const;

export const inTodoOrder = (todos: readonly ConversationTodo[]) =>
  ORDER.flatMap((status) => todos.filter((todo) => todo.status === status));

export const doneTodos = (todos: readonly ConversationTodo[]) =>
  todos.filter(({ status }) => status === 'completed').length;

export const checklistOpens = (todos: readonly ConversationTodo[], tall: boolean) =>
  tall && doneTodos(todos) < todos.length;
