import type { CalendarDate } from '@internationalized/date';

import { snoozeConversation } from '@/server/notices/cleared';
import type { Application } from '@/server/runtime/application';

import { type DemoClock, demoClock } from './calendar';

type PlanningClock = {
  date: CalendarDate;
  timeZone: string;
  at: (days: number, hour: number) => string;
};

const seedTodos = async (
  app: Application,
  repository: string,
  { date, timeZone, at }: PlanningClock,
) => {
  const release = await app.todos.createTodo({
    title: 'Review the release notes',
    notes:
      'Check the login fix and the phone layout for the chamber board before the chamber review. Keep the summary short enough to read on a phone.',
    dueAt: at(0, 13),
    timeZone,
    urls: ['https://example.invalid/release-checklist'],
  });

  // Done with an agent: the chat links back to the to-do as it starts.
  await app.chats.createChat({
    content: 'Draft release notes from this week’s merged work.',
    folder: repository,
    mode: 'folder',
    planningSource: { kind: 'todo', id: release.id },
  });

  // A weekly to-do with an agent schedule behind it.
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
      'Review the linked to-do and list dependency updates worth a look. This is a local demo; do not call external services.',
    schedule: dependencies.repeat ?? { kind: 'once', at: `${date.add({ days: 1 })}T09:00` },
    timeZone,
    // On, so the to-do shows its next run. The demo's model is a fixture.
    enabled: true,
    context: { todoIds: [dependencies.id] },
  });

  await app.todos.createTodo({ title: 'Collect ideas for the next iteration', notes: '' });
  await app.todos.createTodo({
    title: 'Follow up on the mobile screenshots',
    notes: 'Compare the narrow layout with the latest mockup.',
    dueAt: at(-1, 16),
    timeZone,
    conversationKeys: ['TEST-436'],
  });

  const done = await app.todos.createTodo({ title: 'Confirm the test fixtures', notes: '' });

  await app.todos.completeTodo(done.id, { revision: done.revision });

  return release;
};

// An incident review that reminds an hour ahead, so it's in Needs you, and a call that never
// reminds.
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

export const seedPlanning = async (app: Application, repository: string, startedAt: number) => {
  const clock = demoClock(startedAt);
  const { timeZone, date } = clock;

  const at = (days: number, hour: number) => {
    const value = date.add({ days }).toDate(timeZone);

    value.setHours(hour, 0, 0, 0);

    return value.toISOString();
  };

  const release = await seedTodos(app, repository, { date, timeZone, at });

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
    schedule: { kind: 'once', at: `${date.add({ days: 1 })}T09:00` },
    timeZone,
    enabled: false,
    context: { todoIds: [release.id], eventIds: [event.id] },
  });

  const reminder = await app.chats.createChat({
    content: 'Remind me to revisit the release plan tomorrow.',
    mode: 'folder',
  });

  await snoozeConversation(app.context, { key: reminder.key, until: at(1, 11) });
};
