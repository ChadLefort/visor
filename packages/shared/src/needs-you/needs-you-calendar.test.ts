import { describe, expect, test } from 'bun:test';

import type { CalendarEvent, Reminder } from '../calendar/calendar';
import type { HomeCalendarEvent } from '../calendar/calendar-sources';
import { DELIVERY_BOARD } from '../jira/jira-panel.fixture';
import type { Todo } from '../todos/todo-list';
import { needsYouItems } from './needs-you';
import {
  calendarNeedPath,
  calendarNeeds,
  createReminderQueue,
  mayStillStand,
  nextCalendarNeed,
  todayEvents,
} from './needs-you-calendar';
import type { CalendarNeedsInput } from './needs-you-calendar';

const MINUTE = 60_000;
const NOW = Date.parse('2026-11-07T15:00:00.000Z');
const at = (minutes: number) => new Date(NOW + minutes * MINUTE).toISOString();

const piEvent = (fields: Partial<CalendarEvent> = {}): CalendarEvent => ({
  id: 'event-11111111-1111-4111-8111-111111111111',
  title: 'Design review',
  body: '',
  time: { kind: 'timed', start: at(10), end: at(40), timeZone: 'UTC' },
  revision: 0,
  createdAt: at(-600),
  updatedAt: at(-600),
  ...fields,
});

const homeEvent = (fields: Partial<HomeCalendarEvent> = {}): HomeCalendarEvent => ({
  id: 'calendar.work|standup|1',
  calendar: { id: 'calendar.work', name: 'Work' },
  title: 'Standup',
  time: { kind: 'timed', start: at(5), end: at(20) },
  ...fields,
});

const todo = (fields: Partial<Todo> = {}): Todo => ({
  id: 'todo-12345678-1234-4234-8234-123456789abc',
  revision: 0,
  title: 'Water the plants',
  notes: '',
  dueAt: at(-2),
  timeZone: 'UTC',
  createdAt: at(-600),
  updatedAt: at(-600),
  ...fields,
});

const needs = (input: Partial<CalendarNeedsInput>) =>
  calendarNeeds({ now: NOW, timeZone: 'UTC', ...input });

const sources = (events: CalendarEvent[] = [], home: HomeCalendarEvent[] = []) => ({
  events,
  home,
});

const notifyingNeeds = (...args: Parameters<ReturnType<typeof createReminderQueue>>) =>
  createReminderQueue()(...args);

describe('events', () => {
  test('come in at the lead time, count down, and leave a few minutes after they start', () => {
    const event = homeEvent({ time: { kind: 'timed', start: at(15), end: at(45) } });

    const when = (minutes: number) =>
      needs({ sources: sources([], [event]), now: NOW + minutes * MINUTE });

    expect(when(-1)).toEqual([]);
    expect(when(0)).toEqual([
      {
        id: `event:home-assistant:${event.id}:${at(15)}`,
        kind: 'event',
        state: 'upcoming',
        label: '3:15 PM',
        title: 'Standup',
        action: 'In 15 min',
        reason: 'Work · until 3:45 PM',
        detail: '3:15 PM to 3:45 PM · Work · Reminder 15 min before',
        target: {
          kind: 'event',
          source: 'home-assistant',
          id: event.id,
          day: '2026-11-07',
          calendar: { key: 'home-assistant:calendar.work', name: 'Work' },
        },
        at: at(15),
        notify: true,
      },
    ]);
    expect(when(5).map((need) => need.action)).toEqual(['In 10 min']);
    expect(when(15).map((need) => need.action)).toEqual(['Now']);
    expect(when(19).map((need) => need.action)).toEqual(['Now']);
    expect(when(20)).toEqual([]);
  });

  test("come from Visor's calendar and Home Assistant's, soonest first, once each", () => {
    const pi = piEvent();
    const home = homeEvent();

    expect(
      needs({
        sources: sources(
          [pi, pi],
          [
            home,
            home,
            homeEvent({ id: 'later', time: { kind: 'timed', start: at(90), end: at(120) } }),
          ],
        ),
      }).map(({ title, reason, target }) => ({
        title,
        reason,
        source: target.kind === 'event' && target.source,
      })),
    ).toEqual([
      { title: 'Standup', reason: 'Work · until 3:20 PM', source: 'home-assistant' },
      { title: 'Design review', reason: 'Visor calendar · until 3:40 PM', source: 'pi' },
    ]);
  });

  test('a moved event is a new need, so it notifies again', () => {
    const [before] = needs({ sources: sources([piEvent()]) });

    const [after] = needs({
      sources: sources([
        piEvent({ time: { kind: 'timed', start: at(12), end: at(40), timeZone: 'UTC' } }),
      ]),
    });

    expect(before?.id).not.toBe(after?.id);
  });

  test('all-day ones show from the start of their first day in the owner’s zone, without a notice', () => {
    const trip = homeEvent({
      id: 'trip',
      title: 'Trip',
      time: { kind: 'all-day', startDate: '2026-11-07', endDate: '2026-11-09' },
    });

    expect(needs({ sources: sources([], [trip]) })).toEqual([
      expect.objectContaining({ label: 'All day', action: 'Today', reason: 'Work', notify: false }),
    ]);
    // Already Nov 8 in Auckland, so it's yesterday's news there.
    expect(needs({ sources: sources([], [trip]), timeZone: 'Pacific/Auckland' })).toEqual([]);
    expect(needs({ sources: sources([], [trip]), now: NOW + 24 * 60 * MINUTE })).toEqual([]);
  });

  test('all-day ones span their whole day when the clocks change', () => {
    // Auckland moves from +12 to +13 at 2 AM on Sep 27, 2026, so that day is 23 hours long.
    const trip = homeEvent({
      time: { kind: 'all-day', startDate: '2026-09-27', endDate: '2026-09-28' },
    });

    const shown = (now: string) =>
      needs({ sources: sources([], [trip]), now: Date.parse(now), timeZone: 'Pacific/Auckland' })
        .length;

    expect(shown('2026-09-26T11:59:00Z')).toBe(0);
    expect(shown('2026-09-26T12:00:00Z')).toBe(1);
    expect(shown('2026-09-27T10:59:00Z')).toBe(1);
    expect(shown('2026-09-27T11:00:00Z')).toBe(0);
  });
});

describe('todos', () => {
  test('come in at their due time and notify only then', () => {
    expect(needs({ todos: [todo({ dueAt: at(1) })] })).toEqual([]);
    expect(needs({ todos: [todo()] })).toEqual([
      {
        id: `todo:${todo().id}:${at(-2)}`,
        kind: 'todo',
        state: 'due',
        label: '2:58 PM',
        title: 'Water the plants',
        action: 'Due',
        reason: 'Todo due 2:58 PM',
        detail: 'Todo due 2:58 PM',
        target: { kind: 'todo', id: todo().id },
        at: at(-2),
        notify: true,
      },
    ]);

    const [overdue] = needs({ todos: [todo({ dueAt: '2026-11-05T09:00:00.000Z' })] });

    expect(overdue).toMatchObject({
      label: 'Nov 5',
      action: 'Overdue',
      reason: 'Todo due Nov 5, 9:00 AM',
      notify: false,
      overdue: true,
    });
  });

  test('leave when completed or moved later, and undated ones never show', () => {
    expect(
      needs({
        todos: [
          todo({ completedAt: at(-1) }),
          todo({ dueAt: at(60 * 24) }),
          todo({ dueAt: undefined, timeZone: undefined }),
        ],
      }),
    ).toEqual([]);
  });
});

test("an event's own lead brings it in that long before, and the default covers the rest", () => {
  const haircut = homeEvent({
    id: 'haircut',
    title: 'Haircut',
    reminder: '30m',
    time: { kind: 'timed', start: at(25), end: at(70) },
  });

  const review = piEvent({
    reminder: '1h',
    time: { kind: 'timed', start: at(45), end: at(75), timeZone: 'UTC' },
  });

  const standup = homeEvent({ time: { kind: 'timed', start: at(20), end: at(35) } });

  expect(
    needs({ sources: sources([review], [haircut, standup]) }).map(({ title, action }) => [
      title,
      action,
    ]),
  ).toEqual([
    ['Haircut', 'In 25 min'],
    ['Design review', 'In 45 min'],
  ]);
  expect(
    needs({ sources: { ...sources([], [standup]), reminder: '1h' } }).map((need) => need.title),
  ).toEqual(['Standup']);
  expect(
    needs({ sources: { ...sources([], [haircut]), reminder: '5m' } }).map((need) => need.title),
  ).toEqual(['Haircut']);
});

test('says hours for long leads and At start waits for the start', () => {
  const later = (reminder: Reminder, minutes: number) =>
    needs({
      sources: sources([
        piEvent({
          reminder,
          time: { kind: 'timed', start: at(minutes), end: at(minutes + 30), timeZone: 'UTC' },
        }),
      ]),
    }).map((need) => need.action);

  expect(later('2h', 90)).toEqual(['In 1 hr 30 min']);
  expect(later('1d', 23 * 60)).toEqual(['In 23 hr']);
  expect(later('start', 1)).toEqual([]);
  expect(later('start', 0)).toEqual(['Now']);
});

test('None keeps an event out of Needs you and notices, whatever the default', () => {
  const quiet = homeEvent({ reminder: 'none' });

  expect(needs({ sources: sources([], [quiet]) })).toEqual([]);
  expect(needs({ sources: { ...sources([], [homeEvent()]), reminder: 'none' } })).toEqual([]);
  expect(
    nextCalendarNeed({ now: NOW - 60 * MINUTE, timeZone: 'UTC', sources: sources([], [quiet]) }),
  ).toBe(Number.POSITIVE_INFINITY);
});

test('an all-day event with a lead comes in that long before its day, and notifies', () => {
  const trip = homeEvent({
    id: 'trip',
    title: 'Trip',
    reminder: '1d',
    time: { kind: 'all-day', startDate: '2026-11-08', endDate: '2026-11-10' },
  });

  // Nov 7 at 3 PM in UTC is nine hours before the day starts.
  expect(needs({ sources: sources([], [trip]) })).toEqual([
    expect.objectContaining({ label: 'All day', action: 'In 9 hr', notify: true }),
  ]);
  expect(needs({ sources: sources([], [{ ...trip, reminder: '2h' }]) })).toEqual([]);
  expect(
    nextCalendarNeed({
      now: NOW,
      timeZone: 'UTC',
      sources: sources([], [{ ...trip, reminder: '2h' }]),
    }),
  ).toBe(Date.parse('2026-11-07T22:00:00.000Z'));
  expect(
    needs({
      sources: sources([], [{ ...trip, reminder: 'none' }]),
      now: Date.parse('2026-11-08T08:00:00Z'),
    }),
  ).toEqual([]);
});

test('the next need is the soonest lead time or due time still ahead', () => {
  expect(
    nextCalendarNeed({
      now: NOW,
      timeZone: 'UTC',
      sources: sources(
        [piEvent({ time: { kind: 'timed', start: at(60), end: at(90), timeZone: 'UTC' } })],
        [homeEvent()],
      ),
      todos: [todo({ dueAt: at(50) }), todo({ dueAt: at(30), completedAt: at(-1) })],
    }),
  ).toBe(NOW + 45 * MINUTE);
  expect(nextCalendarNeed({ now: NOW, timeZone: 'UTC' })).toBe(Number.POSITIVE_INFINITY);
});

test('an event’s need may still stand while its own calendar went unread, until its time is over', () => {
  const [timed] = needs({ sources: { events: [], home: [homeEvent()] } });
  const allDay = 'event:google:work|offsite:2026-11-07';
  const unread = { homeError: 'down' };
  const when = (minutes: number) => ({ now: NOW + minutes * MINUTE, timeZone: 'UTC' });

  expect(mayStillStand(timed?.id ?? '', unread, when(9))).toBe(true);
  expect(mayStillStand(timed?.id ?? '', { reading: true }, when(9))).toBe(true);
  expect(mayStillStand(timed?.id ?? '', unread, when(10))).toBe(false);
  expect(mayStillStand(timed?.id ?? '', { googleError: 'down' }, when(9))).toBe(false);
  expect(mayStillStand(timed?.id ?? '', {}, when(9))).toBe(false);
  expect(mayStillStand(allDay, { googleError: 'down' }, when(8 * 60))).toBe(true);
  expect(mayStillStand(allDay, { googleError: 'down' }, when(9 * 60))).toBe(false);
  expect(mayStillStand('todo:todo-1:2026-11-07T15:00:00.000Z', unread, when(0))).toBe(false);
  expect(mayStillStand('event:google:x:2026-99-99', { reading: true }, when(0))).toBe(false);
});

test('Calendar or Todos turned off in Settings, Sidebar takes its rows and reminders', () => {
  const input = {
    now: NOW,
    timeZone: 'UTC',
    sources: sources([piEvent()], [homeEvent()]),
    todos: [todo(), todo({ id: 'todo-22345678-1234-4234-8234-123456789abc', dueAt: at(30) })],
  };

  expect(needs(input).map(({ kind }) => kind)).toEqual(['event', 'event', 'todo']);
  expect(notifyingNeeds({ ...input, off: ['calendar'] }).map(({ kind }) => kind)).toEqual(['todo']);
  expect(notifyingNeeds({ ...input, off: ['todos'] }).map(({ kind }) => kind)).toEqual([
    'event',
    'event',
  ]);
  expect(needs({ ...input, off: ['calendar', 'todos'] })).toEqual([]);
  expect(nextCalendarNeed(input)).toBe(NOW + 30 * MINUTE);
  expect(nextCalendarNeed({ ...input, off: ['calendar'] })).toBe(NOW + 30 * MINUTE);
  expect(nextCalendarNeed({ ...input, off: ['todos'] })).toBe(Number.POSITIVE_INFINITY);
});

test('a need opens its event on its day, or its todo', () => {
  expect(
    calendarNeedPath({
      kind: 'event',
      source: 'home-assistant',
      id: 'calendar.work|a b',
      day: '2026-11-07',
    }),
  ).toBe('/calendar?date=2026-11-07&home=calendar.work%7Ca%20b');
  expect(calendarNeedPath({ kind: 'event', source: 'pi', id: 'event-1', day: '2026-11-07' })).toBe(
    '/calendar?date=2026-11-07&event=event-1',
  );
  expect(calendarNeedPath({ kind: 'todo', id: 'todo-1' })).toBe('/todos?todo=todo-1');
});

test('Needs you leads with what’s starting or due, ahead of handoffs', () => {
  const items = needsYouItems({
    issues: [
      {
        key: 'PROJ-1',
        summary: 'Ship the change',
        status: 'QA Passed',
        statusCategory: 'indeterminate',
        type: 'Story',
        priority: 'Medium',
        updated: at(-100),
        mine: true,
      },
    ],
    board: DELIVERY_BOARD,
    shown: new Set(),
    calendar: { sources: sources([], [homeEvent()]), todos: [todo()], now: NOW, timeZone: 'UTC' },
  });

  expect(items.map(({ kind, state, pulls }) => ({ kind, state, pulls }))).toEqual([
    { kind: 'event', state: 'upcoming', pulls: [] },
    { kind: 'todo', state: 'due', pulls: [] },
    { kind: 'jira', state: 'qa-passed', pulls: [] },
  ]);
  expect(items[0]).not.toHaveProperty('notify');
});

test('Google events come in like Home Assistant’s and open by their own id', () => {
  const [need] = needs({
    sources: {
      events: [],
      home: [],
      google: [
        {
          id: 'google:owner@example.com|dentist',
          calendar: { id: 'owner@example.com', name: 'Chell' },
          title: 'Dentist',
          reminder: '30m',
          time: { kind: 'timed', start: at(25), end: at(85) },
        },
      ],
    },
  });

  expect(need).toMatchObject({
    title: 'Dentist',
    action: 'In 25 min',
    reason: 'Chell · until 4:25 PM',
  });
  expect(need && calendarNeedPath(need.target)).toBe(
    '/calendar?date=2026-11-07&google=google%3Aowner%40example.com%7Cdentist',
  );
});

test("today's events are the all-day ones, then what hasn't ended, soonest first", () => {
  const events = todayEvents({
    now: NOW,
    timeZone: 'UTC',
    sources: sources(
      [
        piEvent({
          id: 'later',
          title: 'Dinner',
          time: { kind: 'timed', start: at(240), end: at(300), timeZone: 'UTC' },
        }),
        piEvent({
          id: 'ended',
          title: 'Breakfast',
          time: { kind: 'timed', start: at(-120), end: at(-60), timeZone: 'UTC' },
        }),
        piEvent({
          id: 'tomorrow',
          title: 'Flight',
          time: { kind: 'timed', start: at(600), end: at(700), timeZone: 'UTC' },
        }),
        piEvent({
          id: 'day',
          title: 'Holiday',
          time: { kind: 'all-day', startDate: '2026-11-07', endDate: '2026-11-08' },
        }),
      ],
      [homeEvent({ time: { kind: 'timed', start: at(-5), end: at(20) } })],
    ),
  });

  expect(events.map(({ title, label }) => [title, label])).toEqual([
    ['Holiday', 'All day'],
    ['Standup', '2:55 PM'],
    ['Dinner', '7:00 PM'],
  ]);
  expect(events[1]?.target).toEqual({
    kind: 'event',
    source: 'home-assistant',
    id: 'calendar.work|standup|1',
    day: '2026-11-07',
    calendar: { key: 'home-assistant:calendar.work', name: 'Work' },
  });
  expect(
    todayEvents({ now: NOW, timeZone: 'UTC', sources: sources([piEvent()]), off: ['calendar'] }),
  ).toEqual([]);
});

describe('linked instances', () => {
  const on = { events: true, todos: true, homeAssistant: true };
  const following = { todos: true, events: true, away: false };

  const input = {
    now: NOW,
    timeZone: 'UTC',
    sources: sources([piEvent()], [homeEvent()]),
    todos: [todo()],
  };

  const kinds = (list: { target: { kind: string } }[]) => list.map(({ target }) => target.kind);

  test('a follower leaves synced todo and Visor event reminders to the leader, but not Home Assistant’s', () => {
    expect(kinds(notifyingNeeds(input, { ...on, held: following }))).toEqual(['event']);
    expect(notifyingNeeds(input, { ...on, held: following })[0]?.target).toMatchObject({
      source: 'home-assistant',
    });
    expect(kinds(notifyingNeeds(input, { ...on, held: { ...following, events: false } }))).toEqual([
      'event',
      'event',
    ]);
    expect(kinds(notifyingNeeds(input, { ...on, held: { ...following, todos: false } }))).toEqual([
      'event',
      'todo',
    ]);
  });

  test('one held while the leader is away waits, and fires late once this instance leads', () => {
    const remind = createReminderQueue();
    const away = { ...on, held: { ...following, away: true } };

    expect(kinds(remind(input, away))).toEqual(['event']);

    const later = { ...input, now: NOW + 3 * 60 * MINUTE };

    expect(remind(later, away)).toEqual([]);
    expect(remind(later, { ...on, held: { ...following, todos: false, events: false } })).toEqual([
      expect.objectContaining({ title: 'Water the plants', notify: false }),
    ]);
    expect(remind(later, on)).toHaveLength(1);
    expect(remind({ ...later, todos: [todo({ completedAt: at(100) })] }, on)).toEqual([]);
  });

  test('one held while the leader answers is the leader’s, and doesn’t fire late here', () => {
    const remind = createReminderQueue();

    remind(input, { ...on, held: following });
    expect(remind({ ...input, now: NOW + 60 * MINUTE }, on)).toEqual([]);
  });

  test('one that waited is dropped once a leader answers, which fires it there', () => {
    const remind = createReminderQueue();
    const later = { ...input, now: NOW + 60 * MINUTE };

    remind(input, { ...on, held: { ...following, away: true } });
    remind(later, { ...on, held: following });
    expect(remind(later, on)).toEqual([]);
  });

  test('one that waited but was completed meanwhile never fires', () => {
    const remind = createReminderQueue();

    remind(input, { ...on, held: { ...following, away: true } });
    expect(
      remind({ ...input, now: NOW + 60 * MINUTE, todos: [todo({ completedAt: at(30) })] }, on),
    ).toEqual([]);
  });
});
