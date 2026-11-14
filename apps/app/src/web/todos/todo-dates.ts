import {
  DateFormatter,
  getLocalTimeZone,
  parseAbsolute,
  parseDate,
  parseDateTime,
  toCalendarDate,
  toCalendarDateTime,
  toZoned,
} from '@internationalized/date';
import type { Todo, TodoInput } from '@visor/shared/todo-list';

const LOCALE = new Intl.DateTimeFormat().resolvedOptions().locale;

export const todoDateTime = (dueAt: string | undefined, timeZone: string) =>
  dueAt ? toCalendarDateTime(parseAbsolute(dueAt, timeZone)).toString().slice(0, 16) : '';

export const todoDueAt = (value: string, timeZone: string) =>
  value ? toZoned(parseDateTime(value), timeZone, 'reject').toDate().toISOString() : undefined;

export const dueLabel = (
  todo: Pick<Todo, 'dueAt' | 'timeZone' | 'completedAt'>,
  now = new Date(),
) => {
  if (!todo.dueAt) return undefined;

  const zone = todo.timeZone ?? getLocalTimeZone();
  const due = parseAbsolute(todo.dueAt, zone);
  const today = toCalendarDate(parseAbsolute(now.toISOString(), zone));
  const day = toCalendarDate(due);
  const difference = day.compare(today);
  const overdue = !todo.completedAt && new Date(todo.dueAt).getTime() < now.getTime();

  const date = new DateFormatter(LOCALE, {
    month: 'short',
    day: 'numeric',
    year: day.year !== today.year ? 'numeric' : undefined,
    timeZone: zone,
  }).format(due.toDate());

  const label = difference === 0 ? 'Today' : difference === 1 ? 'Tomorrow' : date;

  return {
    label: `${overdue ? 'Overdue · ' : ''}${label}`,
    time: new DateFormatter(LOCALE, { timeStyle: 'short', timeZone: zone }).format(due.toDate()),
    overdue,
    day: day.toString(),
    calendarDay: toCalendarDate(parseAbsolute(todo.dueAt, getLocalTimeZone())).toString(),
    detail:
      new DateFormatter(LOCALE, {
        dateStyle: 'full',
        timeStyle: 'short',
        timeZone: zone,
      }).format(due.toDate()) + ` (${zone})`,
  };
};

/** A repeat's time of day, like `09:00`, written as the due chip writes its time. */
export const timeOfDay = (time: string) => {
  const [hour = 0, minute = 0] = time.split(':').map(Number);

  return new DateFormatter(LOCALE, { timeStyle: 'short', timeZone: 'UTC' }).format(
    new Date(Date.UTC(2000, 0, 1, hour, minute)),
  );
};

/** An upcoming day's heading: Tomorrow, or its weekday and date. */
export const dayLabel = (date: string, now = new Date(), timeZone = getLocalTimeZone()) => {
  const day = parseDate(date);
  const today = toCalendarDate(parseAbsolute(now.toISOString(), timeZone));

  if (day.compare(today) === 1) return 'Tomorrow';

  return new DateFormatter(LOCALE, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: day.year !== today.year ? 'numeric' : undefined,
    timeZone,
  }).format(day.toDate(timeZone));
};

export const repeatLabel = (repeat: TodoInput['repeat']) => {
  if (!repeat) return undefined;

  if (repeat.kind === 'weekly')
    return repeat.days.length === 7 ? 'Repeats daily' : 'Repeats weekly';

  if (repeat.kind === 'monthly') return `Repeats monthly on day ${repeat.day}`;

  if (repeat.kind === 'interval') return `Every ${repeat.every} ${repeat.unit}`;

  return undefined;
};
