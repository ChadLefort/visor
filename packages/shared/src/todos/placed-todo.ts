import { recentTodo } from './todo-list';
import type { Todo } from './todo-list';

export type PlacedTodo = {
  id: string;
  todo?: Todo;
  before?: Pick<Todo, 'completedAt'>;
};

type TodoLists = { todos?: Todo[]; doneTodos: number };

export const withPlacedTodo = <Lists extends TodoLists>(
  dashboard: Lists,
  { id, todo, before }: PlacedTodo,
  now: number,
): Lists => {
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
