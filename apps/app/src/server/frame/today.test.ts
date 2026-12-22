import { describe, expect, test } from 'bun:test';

import { FRAME_LIMITS, FrameTodaySchema } from '@visor/frame-shared/wire/frame';
import type { CalendarSources } from '@visor/shared/calendar/calendar-sources';
import type { LinkedNow } from '@visor/shared/link/link';
import * as z from 'zod/mini';

import {
  buildToday,
  frameChat,
  frameNeeds,
  linkedChatOf,
  notesText,
  unlistedTodoLinks,
} from './today';
import { CLOCK, dashboard, ticket, todo } from './today.fixture';

const event = (
  id: string,
  title: string,
  time: CalendarSources['events'][number]['time'],
): CalendarSources['events'][number] => ({
  id,
  title,
  body: '',
  time,
  revision: 0,
  createdAt: '2026-11-01T00:00:00.000Z',
  updatedAt: '2026-11-01T00:00:00.000Z',
});

const upcoming = (events: CalendarSources['events']): CalendarSources => ({ events, home: [] });

const noAnswers = () => [];

describe("the frame's Today", () => {
  test("lists today's events, all day first, without ones that ended", () => {
    const today = buildToday(
      dashboard({
        upcoming: upcoming([
          event('ev-1', 'Standup', {
            kind: 'timed',
            start: '2026-11-11T09:00:00Z',
            end: '2026-11-11T09:15:00Z',
            timeZone: 'UTC',
          }),
          event('ev-2', 'Dentist', {
            kind: 'timed',
            start: '2026-11-11T15:00:00Z',
            end: '2026-11-11T16:00:00Z',
            timeZone: 'UTC',
          }),
          event('ev-3', 'Holiday', {
            kind: 'all-day',
            startDate: '2026-11-11',
            endDate: '2026-11-12',
          }),
          event('ev-4', 'Tomorrow', {
            kind: 'timed',
            start: '2026-11-12T15:00:00Z',
            end: '2026-11-12T16:00:00Z',
            timeZone: 'UTC',
          }),
        ]),
      }),
      undefined,
      [],
      CLOCK,
    );

    expect(today.events).toEqual([
      {
        id: 'pi:ev-3',
        title: 'Holiday',
        start: '2026-11-11T00:00:00.000Z',
        allDay: true,
        calendar: 'Visor calendar',
      },
      {
        id: 'pi:ev-2',
        title: 'Dentist',
        start: '2026-11-11T15:00:00.000Z',
        end: '2026-11-11T16:00:00.000Z',
        allDay: false,
        calendar: 'Visor calendar',
      },
    ]);
    expect(today.tomorrow).toEqual({
      id: 'pi:ev-4',
      title: 'Tomorrow',
      start: '2026-11-12T15:00:00.000Z',
      end: '2026-11-12T16:00:00.000Z',
      allDay: false,
    });
    expect(z.safeParse(FrameTodaySchema, today).success).toBe(true);
  });

  test("tomorrow is the first timed event of the owner's next day, from any calendar", () => {
    const timed = (start: string, end: string) => ({
      kind: 'timed' as const,
      start,
      end,
      timeZone: 'America/New_York',
    });

    const board = dashboard({
      upcoming: {
        events: [
          // 8 PM on the 11th in New York, which is already the 12th in UTC.
          event('ev-late', 'Late call', timed('2026-11-12T01:00:00Z', '2026-11-12T02:00:00Z')),
          event('ev-later', 'Lunch', timed('2026-11-12T17:00:00Z', '2026-11-12T18:00:00Z')),
          event('ev-all', 'Holiday', {
            kind: 'all-day',
            startDate: '2026-11-12',
            endDate: '2026-11-13',
          }),
        ],
        home: [
          {
            id: 'calendar.family|school',
            title: 'School run',
            calendar: { id: 'calendar.family', name: 'Family' },
            time: timed('2026-11-12T13:00:00Z', '2026-11-12T13:30:00Z'),
          },
        ],
      },
    });

    const clock = { ...CLOCK, timeZone: 'America/New_York' };

    expect(buildToday(board, undefined, [], clock).tomorrow).toMatchObject({
      id: 'home-assistant:calendar.family|school',
      title: 'School run',
      start: '2026-11-12T13:00:00.000Z',
    });
  });

  test('leaves tomorrow out when nothing timed is on, or Calendar is off', () => {
    const board = dashboard({
      upcoming: upcoming([
        event('ev-1', 'Tomorrow', {
          kind: 'timed',
          start: '2026-11-12T15:00:00Z',
          end: '2026-11-12T16:00:00Z',
          timeZone: 'UTC',
        }),
      ]),
    });

    expect(buildToday(dashboard(), undefined, [], CLOCK)).not.toHaveProperty('tomorrow');
    expect(
      buildToday({ ...board, sidebar: { off: ['calendar'] } }, undefined, [], CLOCK),
    ).not.toHaveProperty('tomorrow');
  });

  const todoId = (n: number) => `todo-11111111-1111-4111-8111-${String(n).padStart(12, '0')}`;

  test('lists every open todo: overdue oldest first, today, upcoming, then undated', () => {
    const today = buildToday(
      dashboard({
        todos: [
          todo({ id: todoId(1) }),
          todo({ id: todoId(2), dueAt: '2026-12-04T09:00:00Z' }),
          todo({ id: todoId(3), dueAt: '2026-11-11T18:00:00Z' }),
          todo({ id: todoId(4), dueAt: '2026-11-10T09:00:00Z' }),
          todo({ id: todoId(5), dueAt: '2026-11-27T09:00:00Z' }),
          todo({ id: todoId(6), dueAt: '2026-11-03T09:00:00Z' }),
          todo({ id: todoId(7) }),
          todo({
            id: todoId(8),
            dueAt: '2026-11-01T09:00:00Z',
            completedAt: '2026-11-01T10:00:00Z',
          }),
        ],
      }),
      undefined,
      [],
      CLOCK,
    );

    expect(today.todos.map(({ id, due, overdue }) => [Number(id.slice(-2)), due, overdue])).toEqual(
      [
        [6, '2026-11-03', true],
        [4, '2026-11-10', true],
        [3, '2026-11-11', false],
        [5, '2026-11-27', false],
        [2, '2026-12-04', false],
        [1, undefined, false],
        [7, undefined, false],
      ],
    );
    expect(today.todos[5]).not.toHaveProperty('due');
    expect(z.safeParse(FrameTodaySchema, today).success).toBe(true);
  });

  test("a todo's day is the owner's, not UTC's", () => {
    // 3 AM on the 12th in UTC is still the evening of the 11th in New York.
    const late = todo({ id: todoId(1), dueAt: '2026-11-12T03:00:00Z' });
    const tomorrow = todo({ id: todoId(2), dueAt: '2026-11-12T15:00:00Z' });
    const board = dashboard({ todos: [tomorrow, late] });
    const owner = { ...CLOCK, timeZone: 'America/New_York' };

    expect(buildToday(board, undefined, [], owner).todos.map(({ due }) => due)).toEqual([
      '2026-11-11',
      '2026-11-12',
    ]);
    expect(buildToday(board, undefined, [], CLOCK).todos.map(({ due }) => due)).toEqual([
      '2026-11-12',
      '2026-11-12',
    ]);
  });

  test('shows at most the limit, keeping the most pressing', () => {
    const many = Array.from({ length: FRAME_LIMITS.todos + 3 }, (_, index) =>
      todo({
        id: todoId(index + 1),
        ...(index < 2 ? {} : { dueAt: `2026-11-${String(index).padStart(2, '0')}T09:00:00Z` }),
      }),
    );

    const listed = buildToday(dashboard({ todos: many }), undefined, [], CLOCK).todos;

    expect(listed).toHaveLength(FRAME_LIMITS.todos);
    expect(listed.every((item) => item.due)).toBe(true);
    expect(listed[0]?.due).toBe('2026-11-02');
  });

  test('todos turned off in the sidebar leave the frame too', () => {
    const today = buildToday(
      dashboard({ todos: [todo({ dueAt: '2026-11-10T09:00:00Z' })], sidebar: { off: ['todos'] } }),
      undefined,
      [],
      CLOCK,
    );

    expect(today.todos).toEqual([]);
  });

  test("shows what's running, then the crons that run next", () => {
    const cron = {
      id: 'cron-1',
      name: 'Morning digest',
      prompt: 'Summarize',
      schedule: { kind: 'weekly' as const, days: [1, 2, 3, 4, 5], times: ['07:00'] },
      enabled: true,
      timeZone: 'UTC',
      revision: 0,
      createdAt: '2026-11-01T00:00:00.000Z',
      updatedAt: '2026-11-01T00:00:00.000Z',
      nextRunAt: '2026-11-12T07:00:00.000Z',
      runs: [],
      summary: 'Weekdays at 7:00 AM',
    };

    const today = buildToday(
      dashboard({
        tickets: [ticket(), ticket({ key: 'TEST-2', status: 'approval' })],
        chats: [ticket({ key: 'chat-1', kind: 'chat', summary: 'Plan the trip' })],
        crons: [
          cron,
          { ...cron, id: 'cron-2', nextRunAt: undefined },
          { ...cron, id: 'cron-3', enabled: false },
        ],
      }),
      { temperature: 61, unit: '°F', condition: 'cloudy' },
      [],
      CLOCK,
    );

    expect(today.weather).toEqual({ temperature: 61, unit: '°F', condition: 'cloudy' });
    expect(today.working).toEqual([
      {
        id: 'agent:TEST-1',
        title: 'Fix the login',
        ref: 'TEST-1',
        stage: 'Implement',
        running: true,
      },
      { id: 'agent:chat-1', title: 'Plan the trip', running: true, chat: 'chat-1' },
      {
        id: 'cron:cron-1',
        title: 'Morning digest',
        running: false,
        next: '2026-11-12T07:00:00.000Z',
      },
    ]);
  });

  test("gives each event its calendar, place and notes, Google's HTML as plain text", () => {
    const today = buildToday(
      dashboard({
        upcoming: {
          events: [
            {
              ...event('ev-1', 'Dentist', {
                kind: 'timed',
                start: '2026-11-11T15:00:00Z',
                end: '2026-11-11T16:00:00Z',
                timeZone: 'UTC',
              }),
              location: ' 12 Main St ',
              body: 'Bring the form.',
            },
          ],
          home: [],
          google: [
            {
              id: 'g-1',
              calendar: { id: 'family', name: 'Family' },
              title: 'Soccer',
              description: 'Cleats &amp; water<br>Field <b>3</b>',
              time: { kind: 'timed', start: '2026-11-11T17:00:00Z', end: '2026-11-11T18:00:00Z' },
            },
          ],
        },
      }),
      undefined,
      [],
      CLOCK,
    );

    expect(
      today.events.map(({ calendar, location, notes }) => ({ calendar, location, notes })),
    ).toEqual([
      { calendar: 'Visor calendar', location: '12 Main St', notes: 'Bring the form.' },
      { calendar: 'Family', location: undefined, notes: 'Cleats & water\nField 3' },
    ]);
    expect(z.safeParse(FrameTodaySchema, today).success).toBe(true);
  });

  test('shows a link in notes as its site, and leaves out a written passcode', () => {
    const invite = [
      'Join Zoom Meeting',
      '<a href="https://acme.zoom.us/j/924?pwd=6hKV.1&amp;from=addon">https://acme.zoom.us/j/924?pwd=6hKV.1&amp;from=addon</a>',
      'Passcode: 482913',
      'Agenda (www.example.com/agenda), or see https://docs.example.com/a.',
    ].join('<br>');

    expect(notesText(invite, 'html')).toEqual({
      notes: [
        'Join Zoom Meeting',
        'acme.zoom.us link',
        'Passcode hidden',
        'Agenda (example.com link), or see docs.example.com link.',
      ].join('\n'),
    });
  });

  test('keeps plain notes as written, angle brackets and entities included', () => {
    expect(notesText('Pick <one> of A &amp; B', 'text')).toEqual({
      notes: 'Pick <one> of A &amp; B',
    });
  });

  test('gives each todo its notes, clipped, and whether it repeats', () => {
    const today = buildToday(
      dashboard({
        todos: [
          todo({ notes: 'x'.repeat(FRAME_LIMITS.notes + 50) }),
          todo({
            id: 'todo-22222222-2222-4222-8222-222222222222',
            title: 'Water the plants',
            notes: '  ',
            dueAt: '2026-11-12T09:00:00Z',
            timeZone: 'UTC',
            repeat: { kind: 'weekly', days: [4], times: ['09:00'] },
          }),
        ],
      }),
      undefined,
      [],
      CLOCK,
    );

    expect(today.todos.map(({ notes, repeats }) => ({ length: notes?.length, repeats }))).toEqual([
      { length: undefined, repeats: true },
      { length: FRAME_LIMITS.notes, repeats: undefined },
    ]);
  });

  test("lists what runs and waits on the linked instances, by the instance it's on", () => {
    const instance = {
      url: 'https://lab.local:3141',
      name: 'Lab Mac',
      color: '#1e4d8c',
      icon: 'laptop',
    } as const;

    const other = { url: 'https://mini.local:3141', name: 'Mac Mini' };

    const linked = [
      {
        instance,
        items: [
          {
            key: 'chat-sync',
            summary: 'Sync the photos',
            status: 'running',
            kind: 'chat',
            readable: true,
            updatedAt: '2026-11-12T10:00:00Z',
          },
          {
            key: 'TEST-12',
            summary: 'Ship the export',
            status: 'running',
            updatedAt: '2026-11-12T08:00:00Z',
          },
          {
            key: 'chat-ask',
            summary: 'Pick a paint',
            status: 'waiting',
            kind: 'chat',
            question: 'Green or blue?',
            readable: true,
            updatedAt: '2026-11-12T07:00:00Z',
          },
          {
            key: 'chat-later',
            summary: 'Snoozed',
            status: 'waiting',
            kind: 'chat',
            question: 'Later?',
            snoozedUntil: '2026-11-13T00:00:00Z',
            updatedAt: '2026-11-12T07:00:00Z',
          },
        ],
      },
      {
        instance: other,
        items: [
          {
            key: 'chat-relay',
            summary: 'Relay',
            status: 'waiting',
            kind: 'chat',
            remoteWaiting: { instance, chat: { key: 'chat-x', summary: 'X' }, kind: 'question' },
            updatedAt: '2026-11-12T09:00:00Z',
          },
        ],
      },
    ] as const satisfies LinkedNow;

    const board = dashboard({ tickets: [ticket({ updatedAt: '2026-11-12T09:00:00Z' })] });

    const today = buildToday(
      board,
      undefined,
      frameNeeds(board, CLOCK, () => [], linked),
      CLOCK,
      linked,
    );

    expect(today.working.map(({ title, ref, detail }) => ({ title, ref, detail }))).toEqual([
      { title: 'Sync the photos', ref: undefined, detail: 'Lab Mac' },
      { title: 'Fix the login', ref: 'TEST-1', detail: undefined },
      { title: 'Ship the export', ref: 'TEST-12', detail: 'Lab Mac' },
    ]);
    expect(today.needs.map(({ title, detail, actions }) => ({ title, detail, actions }))).toEqual([
      { title: 'Pick a paint', detail: 'Lab Mac · Green or blue?', actions: [] },
      { title: 'Relay', detail: expect.stringMatching(/^Lab Mac /), actions: [] },
    ]);

    const badge = { name: 'Lab Mac', color: '#1e4d8c', ink: '#ffffff', icon: 'laptop' } as const;

    expect(today.working.map((work) => work.instance)).toEqual([badge, undefined, badge]);
    expect(today.needs.map((need) => need.instance)).toEqual([badge, badge]);
    expect(() => FrameTodaySchema.parse(today)).not.toThrow();

    const instances = [instance, other];
    const opens = (chat: string | undefined) => chat && linkedChatOf(chat, instances);

    expect(today.working.map(({ chat }) => opens(chat))).toEqual([
      { instance, key: 'chat-sync' },
      undefined,
      undefined,
    ]);
    expect(today.needs.map(({ chat }) => opens(chat))).toEqual([
      { instance, key: 'chat-ask' },
      undefined,
    ]);
    expect(linkedChatOf(today.working[0]?.chat ?? '', [other])).toBeUndefined();
  });

  test('includes shared Needs you items from linked instances with their badge and Dismiss action', () => {
    const peer = {
      url: 'https://m3.local:3141',
      name: 'Mac M3',
      color: '#1e4d8c',
      icon: 'laptop' as const,
    };

    const board = dashboard({
      todos: [todo({ id: 'todo-local', title: 'Local todo', dueAt: '2026-11-11T11:00:00Z' })],
    });

    const needs = frameNeeds(board, CLOCK, () => [], [
      {
        instance: peer,
        items: [],
        needs: [
          {
            id: 'github:review:42',
            kind: 'review',
            state: 'review',
            title: 'Fix flaky CI',
            label: 'PR #42',
            action: 'Review requested',
            reason: 'Ready to check',
            pulls: ['org/repo#42'],
            target: { kind: 'pull', repository: 'org/repo', number: 42 },
          },
          {
            id: 'todo:remote-1',
            kind: 'todo',
            state: 'due',
            title: 'Remote todo',
            label: '11:30 AM',
            action: 'Due today',
            reason: '',
            pulls: [],
            target: { kind: 'todo', id: 'remote-1' },
          },
        ],
      },
    ]);

    const today = buildToday(board, undefined, needs, CLOCK);

    expect(
      today.needs.map(({ title, kind, instance, actions }) => ({
        title,
        kind,
        instance: instance?.name,
        actions: actions.map(({ id }) => id),
      })),
    ).toEqual([
      { title: 'Local todo', kind: 'todo', instance: undefined, actions: ['done', 'dismiss'] },
      { title: 'Remote todo', kind: 'todo', instance: 'Mac M3', actions: ['dismiss'] },
      { title: 'Fix flaky CI', kind: 'review', instance: 'Mac M3', actions: ['dismiss'] },
    ]);
    expect(() => FrameTodaySchema.parse(today)).not.toThrow();
  });

  test("gives a todo its links: chats by title, the frame's own when it may show them, then sites", () => {
    const board = dashboard({
      tickets: [ticket()],
      chats: [
        ticket({ key: 'chat-home', kind: 'chat', summary: 'Porch lights' }),
        ticket({ key: 'chat-done', kind: 'chat', status: 'waiting', summary: 'Old plan' }),
      ],
      todos: [
        todo({
          conversationKeys: ['chat-home', 'chat-done', 'TEST-1', 'chat-gone'],
          urls: [
            'https://www.github.com/visor/pull/1',
            'https://docs.example.com/a?pwd=secret',
            'https://github.com/visor/pull/2',
          ],
        }),
      ],
    });

    expect(buildToday(board, undefined, [], CLOCK).todos[0]?.links).toEqual([
      { kind: 'chat', label: 'Porch lights', chat: 'chat-home' },
      { kind: 'chat', label: 'Old plan' },
      { kind: 'chat', label: 'TEST-1 Fix the login' },
      { kind: 'web', label: 'github.com' },
      { kind: 'web', label: 'docs.example.com' },
    ]);

    expect(unlistedTodoLinks(board)).toEqual(['chat-gone']);

    const archived = [
      ticket({ key: 'chat-gone', kind: 'chat', summary: 'Archived plan', status: 'running' }),
    ];

    expect(buildToday(board, undefined, [], CLOCK, [], archived).todos[0]?.links?.[3]).toEqual({
      kind: 'chat',
      label: 'Archived plan',
    });
  });

  test("a chat in Needs you opens as Working's does; a ticket waiting on the owner doesn't", () => {
    const board = dashboard({
      tickets: [ticket({ status: 'approval' })],
      chats: [
        ticket({ key: 'chat-asks', kind: 'chat', status: 'waiting', question: 'Which porch?' }),
        ticket({
          key: 'chat-repo',
          kind: 'chat',
          status: 'waiting',
          question: 'Rebase?',
          repository: '/code/visor',
        }),
      ],
    });

    expect(frameNeeds(board, CLOCK, () => []).map(({ need }) => [need.title, need.chat])).toEqual([
      ['Fix the login', undefined],
      ['Fix the login', 'chat-asks'],
      ['Fix the login', undefined],
    ]);
  });

  test('opens only chats outside every project, running or waiting on the owner', () => {
    const board = dashboard({
      tickets: [ticket()],
      chats: [
        ticket({ key: 'chat-home', kind: 'chat', summary: 'Porch lights' }),
        ticket({ key: 'chat-repo', kind: 'chat', repository: '/code/visor' }),
        ticket({ key: 'chat-sandbox', kind: 'chat', container: { project: 'visor' } }),
        ticket({ key: 'chat-done', kind: 'chat', status: 'waiting' }),
        ticket({ key: 'chat-asks', kind: 'chat', status: 'waiting', question: 'Which porch?' }),
        ticket({ key: 'chat-archived', kind: 'chat', archivedAt: '2026-11-11T10:00:00Z' }),
      ],
    });

    const keys = [
      'TEST-1',
      'chat-home',
      'chat-repo',
      'chat-sandbox',
      'chat-done',
      'chat-asks',
      'chat-archived',
    ].filter((key) => frameChat(board, CLOCK.now, key));

    expect(keys).toEqual(['chat-home', 'chat-asks']);
    expect(buildToday(board, undefined, [], CLOCK).working.map(({ chat }) => chat)).toEqual([
      undefined,
      'chat-home',
      undefined,
      undefined,
    ]);
  });

  test('caps every list and still counts all needs, within the contract', () => {
    const tickets = Array.from({ length: 20 }, (_, index) =>
      ticket({
        key: `AP-${index}`,
        status: 'blocked',
        updatedAt: `2026-11-11T09:${10 + index}:00Z`,
      }),
    );

    const board = dashboard({ tickets });
    const today = buildToday(board, undefined, frameNeeds(board, CLOCK, noAnswers), CLOCK);

    expect(today.needs).toHaveLength(FRAME_LIMITS.needs);
    expect(today.needsCount).toBe(20);
    expect(z.safeParse(FrameTodaySchema, today).success).toBe(true);
  });
});

describe("the frame's Needs you", () => {
  test('orders due todos, then agents longest waiting, with the actions each allows', () => {
    const board = dashboard({
      tickets: [
        ticket({
          key: 'TEST-7',
          status: 'approval',
          stage: 'publish',
          updatedAt: '2026-11-11T10:00:00Z',
          results: [
            {
              stage: 'validate',
              outcome: 'completed',
              summary: 'ok',
              recordedAt: '2026-11-11T10:00:00Z',
            },
          ],
        }),
        ticket({ key: 'TEST-8', status: 'blocked', blocker: 'Needs a token' }),
        ticket({ key: 'TEST-9', status: 'running', snoozedUntil: '2026-11-11T13:00:00Z' }),
        ticket({ key: 'TEST-10', status: 'approval', archivedAt: '2026-11-11T11:00:00Z' }),
      ],
      chats: [
        ticket({
          key: 'chat-q',
          kind: 'chat',
          status: 'waiting',
          summary: 'Push the fix',
          question: 'Force push now?',
          updatedAt: '2026-11-11T11:00:00Z',
        }),
      ],
      todos: [todo({ dueAt: '2026-11-11T11:00:00Z' })],
    });

    const needs = frameNeeds(board, CLOCK, (asking) =>
      asking.key === 'chat-q' ? ['Yes', 'No', 'Later', 'Never'] : [],
    );

    expect(needs.map(({ need }) => [need.kind, need.ref ?? need.title])).toEqual([
      ['todo', '11:00 AM'],
      ['blocked', 'TEST-8'],
      ['approval', 'TEST-7'],
      ['question', 'Push the fix'],
    ]);

    const [due, blocked, approval, question] = needs.map(({ need }) => need);

    expect(due?.actions.map((action) => action.id)).toEqual(['done', 'dismiss']);
    expect(blocked?.actions.map((action) => action.id)).toEqual(['snooze']);
    expect(blocked?.detail).toBe('Needs a token');
    expect(approval?.actions[0]).toEqual({ id: 'approve', label: 'Start Publish', primary: true });
    expect(approval?.detail).toBe('Validate completed');
    expect(question?.actions.map((action) => action.id)).toEqual([
      'reply:0',
      'reply:1',
      'reply:2',
      'snooze',
    ]);
    expect(question?.ref).toBeUndefined();
  });

  test('leaves out what the owner dismissed', () => {
    const board = dashboard({ todos: [todo({ dueAt: '2026-11-11T11:00:00Z' })] });
    const [need] = frameNeeds(board, CLOCK, noAnswers);

    if (need?.source.kind !== 'item') throw new Error('Expected a todo need.');

    const dismissed = dashboard({
      ...board,
      needDismissals: [
        {
          key: `dismiss:${need.source.item.id}`,
          mode: 'dismiss',
          subject: 'todo:x',
          kind: 'todo',
          label: '',
          title: '',
          action: '',
          at: '2026-11-11T11:30:00.000Z',
        },
      ],
    });

    expect(frameNeeds(dismissed, CLOCK, noAnswers)).toEqual([]);
  });

  test('a server that is down or full comes after the agents, and can be dismissed', () => {
    const board = dashboard({
      tickets: [ticket({ status: 'approval' })],
      servers: [
        { system: 'c0re', name: 'Core-Zero', kind: 'down', since: '2026-11-11T11:00:00.000Z' },
        {
          system: 'at1as',
          name: 'atlas',
          kind: 'disk',
          percent: 93.4,
          since: '2026-11-11T11:00:00.000Z',
        },
      ],
    });

    const needs = frameNeeds(board, CLOCK, noAnswers).map(({ need }) => need);

    expect(needs.map((need) => [need.title, need.detail, need.actions.map((a) => a.id)])).toEqual([
      [expect.any(String), expect.any(String), ['approve', 'snooze']],
      ['Core-Zero is down', 'Check the server · Beszel lost touch with it', ['dismiss']],
      ["atlas's disk is full", 'Free up space · 93% full', ['dismiss']],
    ]);
  });

  test('a need changes its id when its conversation moves on', () => {
    const asking = ticket({ status: 'approval' });
    const [before] = frameNeeds(dashboard({ tickets: [asking] }), CLOCK, noAnswers);

    const [after] = frameNeeds(
      dashboard({ tickets: [{ ...asking, updatedAt: '2026-11-11T11:59:00Z' }] }),
      CLOCK,
      noAnswers,
    );

    expect(before?.need.id).not.toBe(after?.need.id);
  });
});
