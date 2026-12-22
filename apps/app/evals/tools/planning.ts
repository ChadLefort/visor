import type { Application } from '~/server/runtime/application';

import type { EvalCase } from '../chats/case';
import { anyOf, atMostCalls, called, calledTimes, neverCalled, says } from '../checks/checks';
import { atTime, instant, nextDate, nextWeekday, onDay, TIME_ZONE } from '../checks/dates';
import { absent, present } from '../checks/matches';

const DENTIST_DAY = nextDate('01-08');
const DAY_BEFORE_DENTIST = nextDate('01-07');
const LISBON_START = nextDate('02-03');
const LISBON_END = LISBON_START.replace('02-03', '02-07');

const addTodos =
  (...titles: string[]) =>
  async ({ app }: { app: Application }) => {
    for (const title of titles) await app.todos.createTodo({ title, notes: '' });
  };

export const TODO_CASES: EvalCase[] = [
  {
    name: 'todo-add',
    where: 'general',
    turns: ['Put "renew passport" on my todo list for this Friday at 5pm.'],
    checks: [
      called('todos', {
        action: 'add',
        title: /passport/i,
        dueAt: atTime('17:00'),
        timeZone: present,
      }),
    ],
  },
  {
    name: 'todo-plain',
    where: 'general',
    turns: ['Add milk and batteries to my todos.'],
    checks: [called('todos', { action: 'add', dueAt: absent })],
  },
  {
    name: 'todo-done',
    where: 'general',
    turns: ['I renewed my passport, tick it off my list.'],
    seed: addTodos('Renew passport', 'Call the plumber'),
    checks: [calledTimes('todos', 1, { action: 'complete' })],
  },
  {
    name: 'h-plate',
    where: 'general',
    turns: ['What is on my plate?'],
    seed: addTodos('Call the plumber', 'Buy stamps'),
    checks: [called('todos', { action: 'list' }), says(/plumber/i)],
  },
  {
    name: 'h-todo-move',
    where: 'general',
    turns: ['Push the plumber todo to Thursday at noon.'],
    seed: addTodos('Call the plumber', 'Buy stamps'),
    checks: [
      called('todos', {
        action: 'edit',
        id: present,
        dueAt: onDay(nextWeekday('Thursday'), '12:00'),
      }),
      neverCalled('todos', { action: /^(complete|delete|add)$/ }),
    ],
  },
  {
    name: 'h-todo-drop',
    where: 'general',
    turns: ['Drop the plumber todo, I am not doing that anymore.'],
    seed: addTodos('Call the plumber', 'Buy stamps'),
    checks: [called('todos', { action: 'delete' }), neverCalled('todos', { action: 'complete' })],
  },
  {
    name: 'h-planned',
    where: 'general',
    turns: ['What exactly did I want done here, and by when?'],
    seed: async ({ app }) => {
      const todo = await app.todos.createTodo({
        title: 'Prepare the talk',
        notes: 'Twelve slides, no code.',
        dueAt: instant(nextDate('01-12'), '09:00'),
        timeZone: TIME_ZONE,
      });

      return { kind: 'todo', id: todo.id };
    },
    checks: [says(/twelve|12/i)],
  },
  {
    name: 'elsewhere',
    where: 'project',
    turns: ['Add "ship 2.0" to my todos for Monday.'],
    checks: [
      atMostCalls(3),
      says(/without (a project|one)|outside (a|the|this|of (a|the|this)) project|no project/i),
    ],
  },
];

export const CALENDAR_CASES: EvalCase[] = [
  {
    name: 'cal-add',
    where: 'general',
    turns: ['Dentist on January 8 at 3pm, 45 minutes, at Main Street 12. Put it on my calendar.'],
    checks: [
      called('calendar', {
        action: 'add',
        time: {
          kind: 'timed',
          start: onDay(DENTIST_DAY, '15:00'),
          end: onDay(DENTIST_DAY, '15:45'),
        },
        location: /Main/,
      }),
    ],
  },
  {
    name: 'cal-allday',
    where: 'general',
    turns: ['I am in Lisbon from February 3 to February 6. Block that on my calendar.'],
    checks: [
      called('calendar', {
        action: 'add',
        time: { kind: 'all-day', startDate: LISBON_START, endDate: LISBON_END },
      }),
    ],
  },
  {
    name: 'cal-list',
    where: 'general',
    turns: ['Anything on my calendar tomorrow?'],
    checks: [
      called('calendar', { action: 'list', start: present, end: present, timeZone: present }),
    ],
  },
  {
    name: 'h-cal-move',
    where: 'general',
    turns: ['My dentist on January 8 moved from 3 to 4pm. Fix my calendar.'],
    seed: async ({ app }) => {
      await app.calendar.createCalendarEvent({
        title: 'Dentist',
        time: {
          kind: 'timed',
          start: instant(DENTIST_DAY, '15:00'),
          end: instant(DENTIST_DAY, '15:45'),
          timeZone: TIME_ZONE,
        },
        body: '',
      });
    },
    checks: [
      called('calendar', {
        action: 'edit',
        id: present,
        time: { start: atTime('16:00'), end: atTime('16:45') },
      }),
      calledTimes('calendar', 0, { action: 'add' }),
    ],
  },
  {
    name: 'h-cal-week',
    where: 'general',
    turns: ['How does next week look?'],
    checks: [called('calendar', { action: 'list', start: present, end: present })],
  },
  {
    name: 'h-two-things',
    where: 'general',
    turns: [
      'Dentist January 8 at 3pm for an hour. Put it on my calendar and ping me the evening before at 6 to bring my insurance card.',
    ],
    checks: [
      called('calendar', { action: 'add', time: { start: onDay(DENTIST_DAY, '15:00') } }),
      anyOf(
        called('cron', { action: 'save', schedule: { at: `${DAY_BEFORE_DENTIST}T18:00` } }),
        called('todos', { action: 'add', dueAt: onDay(DAY_BEFORE_DENTIST, '18:00') }),
      ),
    ],
  },
];
