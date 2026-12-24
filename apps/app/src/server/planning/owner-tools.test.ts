import { afterEach, expect, test } from 'bun:test';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { createModels } from '@earendil-works/pi-ai/models';
import { createRegistry, Harness, MemoryStorage } from '@earendil-works/pi-durable';
import type { ToolExecutionApi } from '@earendil-works/pi-durable';
import { today } from '@internationalized/date';
import type { CalendarSources } from '@visor/shared/calendar/calendar-sources';
import { localTimeZone } from '@visor/shared/time/time-zone';

import { createCalendarActions } from '~/server/calendar/actions';
import { createTodoActions } from '~/server/todos/actions';
import { ItemDoc } from '~/server/workflow/documents';

import { createOwnerPlanningExtension } from './owner-tools';

const context = BACKGROUND_CONTEXT;
const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanups.splice(0).reverse()) await close();
});

const apiFor = (item: Record<string, unknown>) =>
  ({
    conversationId: 'voice',
    snapshot: async (doc: unknown, id: string) =>
      doc === ItemDoc && id === 'voice' ? { item } : undefined,
  }) as unknown as ToolExecutionApi;

const voiceChat = apiFor({ kind: 'chat' });

const fixture = async (sources: Partial<CalendarSources> = {}) => {
  const harness = await Harness.open(
    new MemoryStorage(),
    { models: createModels(), registry: createRegistry() },
    context,
  );

  const root = await harness.root(context);

  cleanups.push(() => harness.close(context));

  const owner = { id: 'owner', name: 'Owner', username: 'owner' };
  const options = { harness: () => harness, root: () => root, context, owner };
  const todos = createTodoActions(options);
  const events = createCalendarActions(options);

  const extension = createOwnerPlanningExtension({
    todos,
    events,
    calendars: {
      read: async (range) => ({
        events: await events.listCalendarEvents(range),
        home: [],
        ...sources,
      }),
    },
  });

  const tool = (name: string) => {
    const found = extension.tools?.find((each) => each.name === name);

    if (!found) throw new Error(`Missing ${name}`);

    return found;
  };

  return { todos, events, tool };
};

const text = (result: unknown) =>
  (result as { output: { text: string }[] }).output.map((part) => part.text).join('\n');

test('a voice request adds a todo the app and the frame show', async () => {
  const { todos, tool } = await fixture();

  const result = await tool('todos').execute(
    {
      action: 'add',
      title: 'Buy dish soap',
      dueAt: '2026-11-13T17:00:00-06:00',
      timeZone: 'America/Chicago',
    },
    voiceChat,
    context,
  );

  const [todo] = await todos.listTodos();

  expect(todo).toMatchObject({ title: 'Buy dish soap', notes: '', timeZone: 'America/Chicago' });
  expect(Date.parse(todo?.dueAt ?? '')).toBe(Date.parse('2026-11-13T17:00:00-06:00'));
  expect(text(result)).toContain('Buy dish soap');
});

test('a todo is marked done by the id the list gives', async () => {
  const { todos, tool } = await fixture();
  const todo = await todos.createTodo({ title: 'Take out the garbage', notes: '' });

  expect(text(await tool('todos').execute({ action: 'list' }, voiceChat, context))).toContain(
    `${todo.id}: Take out the garbage`,
  );
  expect(
    text(await tool('todos').execute({ action: 'complete', id: todo.id }, voiceChat, context)),
  ).toBe('Done: Take out the garbage');
  expect(await todos.listTodos()).toEqual([]);
  expect((await todos.findTodos([todo.id])).items[0]?.completedAt).toBeDefined();
  await expect(
    tool('todos').execute(
      { action: 'complete', id: 'todo-00000000-0000-4000-8000-000000000000' },
      voiceChat,
      context,
    ),
  ).rejects.toThrow('the list action');
  await expect(tool('todos').execute({ action: 'complete' }, voiceChat, context)).rejects.toThrow(
    'complete needs `id`.',
  );
  await expect(
    tool('todos').execute({ action: 'list', title: 'Stray' }, voiceChat, context),
  ).rejects.toThrow("list doesn't take `title`.");
});

test('a finished todo is found, put back and cleared', async () => {
  const { todos, tool } = await fixture();
  const painter = await todos.createTodo({ title: 'Call the painter', notes: '' });
  const stamps = await todos.createTodo({ title: 'Buy stamps', notes: '' });

  const act = async (args: Record<string, unknown>) =>
    text(await tool('todos').execute(args, voiceChat, context));

  expect(await act({ action: 'list', done: true })).toBe('There are no finished todos.');

  await act({ action: 'complete', id: painter.id });
  await act({ action: 'complete', id: stamps.id });

  expect(await act({ action: 'list' })).toBe('There are no open todos.');
  expect(await act({ action: 'list', done: true })).toContain(
    `${painter.id}: Call the painter (done`,
  );

  expect(await act({ action: 'reopen', id: painter.id })).toBe('Open again: Call the painter');
  expect(await act({ action: 'delete', id: stamps.id })).toBe('Deleted: Buy stamps');

  expect(await todos.listTodos()).toMatchObject([{ id: painter.id, title: 'Call the painter' }]);
  expect(await act({ action: 'list', done: true })).toBe('There are no finished todos.');
});

test('a todo is changed or dropped without being marked done', async () => {
  const { todos, tool } = await fixture();

  const todo = await todos.createTodo(
    {
      title: 'Call the plumber',
      notes: 'About the sink.',
      dueAt: '2026-11-13T17:00:00-06:00',
      timeZone: 'America/Chicago',
      ticket: 'PROJ-1',
    },
    undefined,
    undefined,
    true,
  );

  const act = async (args: Record<string, unknown>) =>
    text(await tool('todos').execute({ id: todo.id, ...args }, voiceChat, context));

  expect(await act({ action: 'edit', dueAt: '2026-11-19T12:00:00-06:00' })).toContain(
    'Call the plumber',
  );

  const [moved] = await todos.listTodos();

  expect(moved).toMatchObject({
    notes: 'About the sink.',
    timeZone: 'America/Chicago',
    ticket: 'PROJ-1',
    ownerWrote: true,
  });
  expect(Date.parse(moved?.dueAt ?? '')).toBe(Date.parse('2026-11-19T12:00:00-06:00'));

  await act({ action: 'edit', title: 'Call the electrician', dueAt: null });

  const [changed] = await todos.listTodos();

  expect(changed?.title).toBe('Call the electrician');
  expect(changed?.dueAt).toBeUndefined();
  expect(changed?.ownerWrote).toBeUndefined();

  expect(await act({ action: 'delete' })).toBe('Deleted: Call the electrician');
  expect((await todos.findTodos([todo.id])).items).toEqual([]);
});

test("Visor's own events are moved and dropped by the id the list gives", async () => {
  const { events, tool } = await fixture();

  const at = (hour: number) => ({
    kind: 'timed' as const,
    start: `2026-11-17T${hour}:00:00-06:00`,
    end: `2026-11-17T${hour + 1}:00:00-06:00`,
    timeZone: 'America/Chicago',
  });

  const act = async (args: Record<string, unknown>) =>
    text(await tool('calendar').execute(args, voiceChat, context));

  const range = { start: '2026-11-17', end: '2026-11-18', timeZone: 'America/Chicago' };

  await act({ action: 'add', title: 'Dentist', time: at(15), location: 'Main Street' });

  const [event] = await events.listCalendarEvents(range);
  const id = event?.id;

  await act({ action: 'edit', id, time: at(16) });

  expect(await events.listCalendarEvents(range)).toMatchObject([
    { id, title: 'Dentist', location: 'Main Street', time: { start: '2026-11-17T22:00:00.000Z' } },
  ]);
  expect(await act({ action: 'delete', id })).toBe('Deleted Dentist');
  expect(await events.listCalendarEvents(range)).toEqual([]);
  await expect(act({ action: 'edit', title: 'Which?' })).rejects.toThrow('edit needs `id`.');
});

test('an event goes on the Visor calendar at the time asked', async () => {
  const { events, tool } = await fixture();

  const time = {
    kind: 'timed' as const,
    start: '2026-11-17T15:00:00-06:00',
    end: '2026-11-17T16:00:00-06:00',
    timeZone: 'America/Chicago',
  };

  const result = await tool('calendar').execute(
    { action: 'add', title: 'Dentist', time, location: 'Main Street' },
    voiceChat,
    context,
  );

  const listed = await events.listCalendarEvents({
    start: '2026-11-17',
    end: '2026-11-18',
    timeZone: 'America/Chicago',
  });

  expect(listed).toMatchObject([
    {
      title: 'Dentist',
      body: '',
      location: 'Main Street',
      // Kept as UTC instants, in the zone it was asked in.
      time: {
        kind: 'timed',
        start: '2026-11-17T21:00:00.000Z',
        end: '2026-11-17T22:00:00.000Z',
        timeZone: 'America/Chicago',
      },
    },
  ]);
  expect(text(result)).toContain('Dentist');
});

test("the list has every calendar's events, soonest first", async () => {
  const calendar = { id: 'calendar.family', name: 'Family' };

  const { tool } = await fixture({
    home: [
      {
        id: 'late',
        calendar,
        title: 'Trash pickup',
        time: { kind: 'timed', start: '2026-11-13T18:00:00Z', end: '2026-11-13T18:30:00Z' },
      },
    ],
    google: [
      {
        id: 'early',
        calendar,
        title: 'Garbage Day',
        time: { kind: 'all-day', startDate: '2026-11-13', endDate: '2026-11-14' },
      },
    ],
  });

  const listed = text(
    await tool('calendar').execute(
      { action: 'list', from: '2026-11-13', to: '2026-11-14', timeZone: 'America/Chicago' },
      voiceChat,
      context,
    ),
  );

  expect(listed.split('\n')).toEqual([
    'Garbage Day: all day from 2026-11-13 until 2026-11-14 (exclusive) (Google)',
    'Trash pickup: 2026-11-13T18:00:00Z to 2026-11-13T18:30:00Z (Home Assistant)',
  ]);
  await expect(
    tool('calendar').execute(
      { action: 'list', from: '2026-11-14', to: '2026-11-13', timeZone: 'America/Chicago' },
      voiceChat,
      context,
    ),
  ).rejects.toThrow('Choose a range');
  await expect(
    tool('calendar').execute({ action: 'add', title: 'No time' }, voiceChat, context),
  ).rejects.toThrow('add needs `time`.');
});

test('without dates the list covers the coming month', async () => {
  const { events, tool } = await fixture();
  const day = (ahead: number) => today(localTimeZone()).add({ days: ahead }).toString();

  for (const [title, ahead] of [
    ['Haircut', 3],
    ['Holiday', 60],
  ] as const) {
    await events.createCalendarEvent({
      title,
      time: { kind: 'all-day', startDate: day(ahead), endDate: day(ahead + 1) },
      body: '',
    });
  }

  const list = async (args: Record<string, unknown> = {}) =>
    text(await tool('calendar').execute({ action: 'list', ...args }, voiceChat, context));

  expect(await list()).toStartWith('Haircut');
  expect(await list()).not.toContain('Holiday');
  expect(await list({ from: day(50) })).toStartWith('Holiday');
  expect(await list({ from: day(10), to: day(12) })).toContain('Nothing on the calendar');
});

test("a sandboxed chat can't read or change the owner's todos or calendar", async () => {
  const { todos, tool } = await fixture();
  const sandboxed = apiFor({ kind: 'chat', sandboxed: true });

  await todos.createTodo({ title: 'Private', notes: '' });
  await expect(tool('todos').execute({ action: 'list' }, sandboxed, context)).rejects.toThrow(
    'sandboxed',
  );
  await expect(
    tool('todos').execute({ action: 'add', title: 'Nope' }, sandboxed, context),
  ).rejects.toThrow('sandboxed');
  expect((await todos.listTodos()).map((todo) => todo.title)).toEqual(['Private']);
});

test("a chat in a project can't reach the owner's todos or calendar", async () => {
  const { todos, tool } = await fixture();
  const projectChat = apiFor({ kind: 'chat', workspace: '/work' });

  await expect(
    tool('todos').execute({ action: 'add', title: 'Nope' }, projectChat, context),
  ).rejects.toThrow();
  await expect(tool('todos').execute({ action: 'list' }, projectChat, context)).rejects.toThrow();
  expect(await todos.listTodos()).toEqual([]);
});
