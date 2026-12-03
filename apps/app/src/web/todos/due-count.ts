import type { Todo } from '@visor/shared/todos/todo-list';

/**
 * How many open todos are due by the end of the owner's day, overdue ones included, as the Todos
 * page's Today group holds them. A todo with no date isn't due; a repeating one counts by the
 * occurrence it shows. Plain `Date` reads the day where this device is, so the rail needs no date
 * library to show it.
 */
export const dueTodayCount = (
  todos: readonly Pick<Todo, 'dueAt' | 'completedAt'>[] = [],
  now = new Date(),
) => {
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime();

  return todos.filter(
    ({ dueAt, completedAt }) => !completedAt && dueAt && Date.parse(dueAt) < tomorrow,
  ).length;
};
