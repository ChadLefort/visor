import type { CalendarDate } from '@internationalized/date';

import { snoozeConversation } from '~/server/notices/cleared';
import type { Application } from '~/server/runtime/application';

import { demoClock } from './calendar';
import type { DemoClock } from './calendar';

type PlanningClock = {
  date: CalendarDate;
  timeZone: string;
  at: (days: number, hour: number) => string;
};

const seedDependencyReview = async (app: Application, { date, timeZone, at }: PlanningClock) => {
  const dependencies = await app.todos.createTodo({
    title: 'Weekly dependency review',
    notes: 'Check the updates, note anything risky, and leave publication to the owner.',
    dueAt: at(1, 9),
    timeZone,
    repeat: {
      kind: 'weekly',
      days: [date.add({ days: 1 }).toDate(timeZone).getDay()],
      times: ['09:00'],
    },
  });

  await app.crons.createCron({
    name: 'Dependency review',
    prompt:
      'Review the linked todo and list dependency updates worth a look. This is a local demo; do not call external services.',
    schedule: dependencies.repeat ?? {
      kind: 'once',
      at: `${date.add({ days: 1 }).toString()}T09:00`,
    },
    timeZone,
    enabled: true,
    context: { todoIds: [dependencies.id] },
  });
};

const seedTodos = async (
  app: Application,
  repository: string,
  { date, timeZone, at }: PlanningClock,
  boardRuns: string[],
) => {
  const release = await app.todos.createTodo({
    title: 'Review the release notes',
    notes:
      'Check the login fix and the phone layout for the chamber board before the chamber review. Keep the summary short enough to read on a phone.',
    dueAt: at(0, 13),
    timeZone,
    urls: ['https://example.invalid/release-checklist'],
  });

  await app.chats.createChat({
    content: 'Draft release notes from this week’s merged work.',
    folder: repository,
    mode: 'folder',
    planningSource: { kind: 'todo', id: release.id },
  });

  await seedDependencyReview(app, { date, timeZone, at });
  await app.todos.createTodo({ title: 'Collect ideas for the next iteration', notes: '' });
  await app.todos.createTodo({
    title: 'Follow up on the mobile screenshots',
    notes: 'Compare the narrow layout with the latest mockup.',
    dueAt: at(-1, 16),
    timeZone,
    conversationKeys: boardRuns,
  });

  const done = await app.todos.createTodo({ title: 'Confirm the test fixtures', notes: '' });

  await app.todos.completeTodo(done.id, { revision: done.revision });

  return release;
};

const seedReminders = async (app: Application, { timeZone, at: soon }: DemoClock) => {
  await app.calendar.createCalendarEvent({
    title: 'Incident review: delayed payment webhooks',
    body: 'Walk through Friday’s timeline and agree on the follow-ups.',
    location: 'Relaxation vault',
    time: { kind: 'timed', start: soon(45), end: soon(75), timeZone },
    reminder: '1h',
  });
  await app.calendar.createCalendarEvent({
    title: 'Payments provider call',
    body: 'Optional; join if there is time.',
    time: { kind: 'timed', start: soon(20), end: soon(50), timeZone },
    reminder: 'none',
  });
};

const planningClock = (startedAt: number) => {
  const clock = demoClock(startedAt);

  const at = (days: number, hour: number) => {
    const value = clock.date.add({ days }).toDate(clock.timeZone);

    value.setHours(hour, 0, 0, 0);

    return value.toISOString();
  };

  return { clock, at };
};

export const seedPlanning = async (
  app: Application,
  repository: string,
  startedAt: number,
  boardRuns = ['TEST-436'],
) => {
  const { clock, at } = planningClock(startedAt);
  const { timeZone, date } = clock;

  const release = await seedTodos(app, repository, { date, timeZone, at }, boardRuns);

  const event = await app.calendar.createCalendarEvent({
    title: 'Chamber review',
    body: 'Review the linked checklist and conversation. Decide what is ready and what still needs a follow-up.',
    location: 'Observation room',
    time: { kind: 'timed', start: at(0, 14), end: at(0, 15), timeZone },
    links: { todoIds: [release.id], conversationKeys: ['TEST-428'] },
  });

  await seedReminders(app, clock);
  await app.calendar.createCalendarEvent({
    title: 'Focus time',
    body: 'An uninterrupted morning for the next iteration.',
    time: { kind: 'timed', start: at(1, 10), end: at(1, 12), timeZone },
  });
  await app.calendar.createCalendarEvent({
    title: 'Sprint planning',
    body: 'Capture next sprint’s priorities without starting any agents.',
    time: {
      kind: 'all-day',
      startDate: date.add({ days: 2 }).toString(),
      endDate: date.add({ days: 3 }).toString(),
    },
  });
  await app.crons.createCron({
    name: 'Prepare chamber review',
    prompt:
      'Summarize the linked notes and suggest an agenda. This is a local demo; do not call external services.',
    schedule: { kind: 'once', at: `${date.add({ days: 1 }).toString()}T09:00` },
    timeZone,
    enabled: false,
    context: { todoIds: [release.id], eventIds: [event.id] },
  });
};

export const seedSnoozed = async (app: Application, startedAt: number) => {
  const { at } = planningClock(startedAt);

  const reminder = await app.chats.createChat({
    content: 'Remind me to revisit the release plan tomorrow.',
    mode: 'folder',
  });

  await snoozeConversation(app.context, { key: reminder.key, until: at(1, 11) });
};
