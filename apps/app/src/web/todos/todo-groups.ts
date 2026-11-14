import { getLocalTimeZone, parseAbsolute, toCalendarDate } from '@internationalized/date';

type Groupable = { dueAt?: string; completedAt?: string };

export type TodoGroups<T> = {
  /** Due today or earlier, overdue ones included. */
  today: T[];
  /** Due later, a group per day in date order. */
  upcoming: { date: string; todos: T[] }[];
  /** No due date. */
  someday: T[];
  /** Done, the latest first. */
  completed: T[];
};

/** A to-do list's groups, by the owner's day. Within a group, to-dos keep the order given. */
export const groupTodos = <T extends Groupable>(
  todos: readonly T[],
  timeZone = getLocalTimeZone(),
  now = new Date(),
): TodoGroups<T> => {
  const today = toCalendarDate(parseAbsolute(now.toISOString(), timeZone));
  const groups: TodoGroups<T> = { today: [], upcoming: [], someday: [], completed: [] };
  const later = new Map<string, T[]>();

  for (const todo of todos) {
    if (todo.completedAt) {
      groups.completed.push(todo);
    } else if (!todo.dueAt) {
      groups.someday.push(todo);
    } else {
      const day = toCalendarDate(parseAbsolute(todo.dueAt, timeZone));

      if (day.compare(today) <= 0) {
        groups.today.push(todo);
      } else {
        later.set(day.toString(), [...(later.get(day.toString()) ?? []), todo]);
      }
    }
  }

  groups.upcoming = [...later]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, items]) => ({ date, todos: items }));
  groups.completed.sort((a, b) => (b.completedAt ?? '').localeCompare(a.completedAt ?? ''));

  return groups;
};

/**
 * The to-do a move goes before in the whole list, from a drop beside a row in one group. A drop
 * after a group's last row lands before whatever follows it in the list, so other groups keep their
 * order.
 */
export const moveTarget = (
  order: readonly string[],
  id: string,
  target: string,
  position: 'before' | 'after',
) => {
  if (position === 'before') return target;

  const rest = order.filter((item) => item !== id);

  return rest[rest.indexOf(target) + 1] ?? null;
};
