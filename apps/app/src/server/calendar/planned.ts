import { parseAbsolute, parseDate, toCalendarDate } from '@internationalized/date';
import type { CalendarDate } from '@internationalized/date';
import type { CalendarRange } from '@visor/shared/calendar/calendar';
import type { PlannedItem } from '@visor/shared/calendar/planned';
import { describeSchedule, nextRun } from '@visor/shared/crons/cron-schedule';
import { MIN_INTERVAL_MINUTES } from '@visor/shared/crons/crons';
import type { Cron } from '@visor/shared/crons/crons';
import { conversationsOf } from '@visor/shared/home/dashboard';
import type { Dashboard } from '@visor/shared/home/dashboard';
import type { Todo } from '@visor/shared/todos/todo-list';

export type Planning = Pick<Dashboard, 'tickets' | 'chats' | 'todos' | 'crons'>;

const instantDay = (at: string, zone: string) => toCalendarDate(parseAbsolute(at, zone)).toString();

const MOST_RUNS_A_DAY = Math.ceil((24 * 60) / MIN_INTERVAL_MINUTES) + 1;

const RUNS_PER_DAY = 4;

export const scheduledRuns = (cron: Cron, after: Date, end: Date) => {
  const anchor = new Date(cron.nextRunAt ?? cron.createdAt);
  const runs: Date[] = [];
  let next =
    cron.schedule.kind === 'interval' && anchor > after
      ? anchor
      : nextRun(cron.schedule, cron.timeZone, after, anchor);

  while (next && next < end && runs.length < MOST_RUNS_A_DAY) {
    runs.push(next);
    next = nextRun(cron.schedule, cron.timeZone, next, anchor);
  }

  return runs;
};

const dueTodos = (todos: Todo[], zone: string): PlannedItem[] =>
  todos.flatMap((todo) =>
    todo.dueAt && !todo.completedAt
      ? [
          {
            id: todo.id,
            kind: 'todo',
            title: todo.title,
            day: instantDay(todo.dueAt, zone),
            at: todo.dueAt,
            todo: todo.id,
          },
        ]
      : [],
  );

const snoozedChats = (dashboard: Planning, zone: string): PlannedItem[] => {
  const items: PlannedItem[] = [];
  const seen = new Set<string>();

  for (const conversation of conversationsOf(dashboard)) {
    if (!conversation.snoozedUntil || seen.has(conversation.key)) continue;

    seen.add(conversation.key);
    items.push({
      id: conversation.key,
      kind: 'snoozed',
      title: conversation.summary,
      day: instantDay(conversation.snoozedUntil, zone),
      at: conversation.snoozedUntil,
      chat: conversation.key,
    });
  }

  return items;
};

const runsLabel = (cron: Cron, count: number) =>
  `${cron.schedule.kind === 'interval' ? `${describeSchedule(cron.schedule)}, ` : ''}${count} runs`;

const cronRuns = (crons: Cron[], days: CalendarDate[], zone: string, now: number) => {
  const items: PlannedItem[] = [];

  for (const cron of crons) {
    if (!cron.enabled) continue;

    for (const day of days) {
      const from = new Date(Math.max(day.toDate(zone).getTime() - 1, now - 1));

      const times = scheduledRuns(cron, from, day.add({ days: 1 }).toDate(zone)).map((at) =>
        at.toISOString(),
      );

      const [first] = times;
      const shared = { kind: 'run', title: cron.name, day: day.toString(), cron: cron.id } as const;

      if (first && times.length > RUNS_PER_DAY) {
        items.push({
          ...shared,
          id: `${cron.id}:${day.toString()}`,
          at: first,
          runs: { times, label: runsLabel(cron, times.length) },
        });
      } else for (const at of times) items.push({ ...shared, id: `${cron.id}:${at}`, at });
    }
  }

  return items;
};

const daysOf = ({ start, end }: CalendarRange) => {
  const days: CalendarDate[] = [];

  for (let day = parseDate(start); day.toString() < end; day = day.add({ days: 1 })) days.push(day);

  return days;
};

export const plannedItems = (dashboard: Planning, range: CalendarRange, now: number) =>
  [
    ...dueTodos(dashboard.todos ?? [], range.timeZone),
    ...snoozedChats(dashboard, range.timeZone),
    ...cronRuns(dashboard.crons ?? [], daysOf(range), range.timeZone, now),
  ].filter((item) => item.day >= range.start && item.day < range.end);
