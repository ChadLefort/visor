import { parseAbsolute, toCalendarDate } from '@internationalized/date';

import { localTimeZone } from '../time/time-zone';

type Groupable = { dueAt?: string; completedAt?: string };

export type TodoGroups<T> = {
  today: T[];
  upcoming: { date: string; todos: T[] }[];
  someday: T[];
  completed: T[];
};

export const groupTodos = <T extends Groupable>(
  todos: readonly T[],
  timeZone = localTimeZone(),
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

export const moveTarget = (
  order: readonly string[],
  id: string,
  target: string,
  position: 'before' | 'after',
) => {
  if (target === id) return undefined;

  const rest = order.filter((item) => item !== id);
  const before = position === 'before' ? target : (rest[rest.indexOf(target) + 1] ?? null);
  const at = order.indexOf(id);

  return at >= 0 && before === (order[at + 1] ?? null) ? undefined : before;
};
