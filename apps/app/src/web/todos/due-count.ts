import type { Todo } from '@visor/shared/todo-list';

/**
 * How many open to-dos are due by the end of the owner's day, overdue ones included, as the To-dos
 * page's Today group holds them. A to-do with no date isn't due; a repeating one counts by the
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
