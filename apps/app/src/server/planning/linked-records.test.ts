import { afterEach, expect, test } from 'bun:test';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { createModels } from '@earendil-works/pi-ai/models';
import { createRegistry, Harness, MemoryStorage } from '@earendil-works/pi-durable';
import type { CalendarEvent } from '@visor/shared/calendar';

import { createCalendarActions } from '@/server/calendar/actions';
import { calendarDraft } from '@/server/calendar/calendar.fixture';
import { createTodoActions } from '@/server/todos/actions';
import { TodoListDoc } from '@/server/todos/documents';

import { createLinkedRecords } from './linked-records';

const context = BACKGROUND_CONTEXT;
const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanups.splice(0).reverse()) await close();
});

const macbookUrl = 'https://pi-macbook.example.com';
const imacUrl = 'https://pi-imac.example.com';

// One instance's own Pi Durable documents, with its own owner and clock.
const instance = async (url: string, ownerId: string) => {
  const harness = await Harness.open(
    new MemoryStorage(),
    { models: createModels(), registry: createRegistry() },
    context,
  );

  const root = await harness.root(context);
  let clock = Date.parse('2026-03-01T12:00:00.000Z');
  const owner = { id: ownerId, name: 'Chell', username: 'chell' };
  const options = { harness: () => harness, root: () => root, context, owner, now: () => clock };
  const moved: { id: string; before: CalendarEvent['time']; after: CalendarEvent['time'] }[] = [];
  const retired: string[] = [];

  cleanups.push(() => harness.close(context));

  return {
    url,
    root,
    moved,
    retired,
    todos: createTodoActions(options),
    events: createCalendarActions(options),
    // What a synced event's move does to the schedules that follow it, as an edit here does.
    records: createLinkedRecords({
      ...options,
      onMoved: async (_tx, id, before, after) => {
        moved.push({ id, before, after });

        return async () => {
          retired.push(id);
        };
      },
    }),
    later: (ms = 60_000) => {
      clock += ms;
    },
  };
};

type Instance = Awaited<ReturnType<typeof instance>>;

// Everything one instance has, written to another, as a sync round does through the leader, each
// todo changed by `change`.
const copy = async (from: Instance, to: Instance, change = (value: object) => value) => {
  const todos = (await from.records.todos.read(from.url)).map((record) =>
    record.value && typeof record.value === 'object'
      ? { ...record, value: change(record.value) }
      : record,
  );

  await to.records.todos.write(todos, to.url);
  await to.records.events.write(await from.records.events.read(), to.url);
};

const pair = async () => ({
  macbook: await instance(macbookUrl, 'owner-macbook'),
  imac: await instance(imacUrl, 'owner-imac'),
});

test('a synced todo becomes this owner’s, and a newer edit replaces it with a new revision', async () => {
  const { macbook, imac } = await pair();
  const made = await macbook.todos.createTodo({ title: 'Water the plants', notes: '' });

  await copy(macbook, imac);

  const [copied] = await imac.todos.listTodos();

  expect(copied).toEqual(made);

  imac.later();
  await imac.todos.editTodo(made.id, { title: 'Water the fern', notes: '', revision: 0 });
  await copy(imac, macbook);

  const [edited] = await macbook.todos.listTodos();

  expect(edited).toMatchObject({ title: 'Water the fern', revision: 1 });
  // An edit made here from the copy it replaced is stale.
  await expect(
    macbook.todos.editTodo(made.id, { title: 'Water the cactus', notes: '', revision: 0 }),
  ).rejects.toThrow('changed');

  // An older copy coming back changes nothing.
  await macbook.records.todos.write(
    [{ id: made.id, at: Date.parse(made.updatedAt), value: { ...made, revision: undefined } }],
    macbookUrl,
  );
  expect((await macbook.todos.listTodos())[0]?.title).toBe('Water the fern');
});

test('a deleted todo or event leaves a tombstone a stale copy can’t bring back', async () => {
  const { macbook, imac } = await pair();
  const todo = await macbook.todos.createTodo({ title: 'Renew the domain', notes: '' });
  const event = await macbook.events.createCalendarEvent(calendarDraft);

  await copy(macbook, imac);
  macbook.later();
  await macbook.todos.deleteTodo(todo.id, { revision: 0 });
  await macbook.events.deleteCalendarEvent(event.id, { revision: 0 });

  // iMac still has its copies, which come back to MacBook first.
  await copy(imac, macbook);
  expect(await macbook.todos.listTodos()).toEqual([]);
  await expect(macbook.events.getCalendarEvent(event.id)).rejects.toThrow('not found');

  await copy(macbook, imac);
  expect(await imac.todos.listTodos()).toEqual([]);
  await expect(imac.events.getCalendarEvent(event.id)).rejects.toThrow('not found');
  expect(await imac.records.todos.read(imacUrl)).toEqual([
    { id: todo.id, at: Date.parse('2026-03-01T12:01:00.000Z'), deleted: true },
  ]);
});

test('a todo started as a workflow names the instance its local task runs on elsewhere', async () => {
  const { macbook, imac } = await pair();
  const made = await macbook.todos.createTodo({ title: 'Fix the login', notes: '' });
  const task = 'task-12345678-1234-4234-8234-123456789abc';

  await macbook.root.commit(async (tx) => {
    const todo = (await tx.doc(TodoListDoc, macbook.root.id)).todos[made.id];

    if (todo) todo.workflow = task;
  }, context);

  const [started] = await macbook.todos.listTodos();

  expect(started).not.toHaveProperty('workflowOn');
  await copy(macbook, imac);
  expect((await imac.todos.listTodos())[0]).toMatchObject({
    workflow: task,
    workflowOn: macbookUrl,
  });

  // Back on its own instance it names none, and the two copies still agree.
  await copy(imac, macbook);
  expect((await macbook.todos.listTodos())[0]).toEqual(started);
  expect(await imac.records.todos.read(imacUrl)).toEqual(
    await macbook.records.todos.read(macbookUrl),
  );
});

const startFields = {
  ticket: 'PROJ-42',
  project: '/work/visor',
  start: { workflow: 'build', model: { provider: 'fixture', modelId: 'fixture' } },
};

test("a todo's ticket, project and start sync, and one without them holds only what it always had", async () => {
  const { macbook, imac } = await pair();
  const plain = await macbook.todos.createTodo({ title: 'Water the plants', notes: '' });

  const linked = await macbook.todos.createTodo({
    title: 'Fix the login',
    notes: '',
    ...startFields,
  });

  // A plain todo's record holds only the fields it always had.
  expect((await macbook.records.todos.read(macbookUrl)).find(({ id }) => id === plain.id)).toEqual({
    id: plain.id,
    at: Date.parse(plain.updatedAt),
    value: {
      id: plain.id,
      title: 'Water the plants',
      notes: '',
      createdAt: plain.createdAt,
      updatedAt: plain.updatedAt,
    },
  });

  await copy(macbook, imac);
  expect((await imac.todos.listTodos()).find(({ id }) => id === linked.id)).toEqual(linked);
});

test("what Start did and the owner's marker stay home, a copy claiming them plants nothing, and the copies agree", async () => {
  const { macbook, imac } = await pair();

  const made = await macbook.todos.createTodo(
    { title: 'Fix the login', notes: '' },
    undefined,
    context,
    true,
  );

  await macbook.root.commit(async (tx) => {
    const todo = (await tx.doc(TodoListDoc, macbook.root.id)).todos[made.id];

    if (todo) {
      todo.started = [
        { key: 'chat-12345678-1234-4234-8234-123456789abc', at: '2026-03-01T12:00:00.000Z' },
      ];
      todo.asked = [imacUrl];
    }
  }, context);

  const [started] = await macbook.todos.listTodos();

  // Nothing of it goes out with the record.
  expect(JSON.stringify(await macbook.records.todos.read(macbookUrl))).not.toMatch(
    /started|asked|ownerWrote/,
  );

  await copy(macbook, imac, (value) => ({
    ...value,
    started: [{ key: 'chat-12345678-1234-4234-8234-123456789abd', at: '2026-03-01T12:00:00.000Z' }],
    asked: [macbookUrl],
    ownerWrote: true,
  }));

  for (const field of ['started', 'asked', 'ownerWrote'])
    expect((await imac.todos.listTodos())[0]).not.toHaveProperty(field);

  await copy(imac, macbook);
  expect((await macbook.todos.listTodos())[0]).toEqual(started);
  expect(await imac.records.todos.read(imacUrl)).toEqual(
    await macbook.records.todos.read(macbookUrl),
  );
});

test("a copy whose words differ takes the owner's marker away; one that only respaces them keeps it", async () => {
  const { macbook, imac } = await pair();

  const made = await macbook.todos.createTodo(
    { title: 'Fix the login', notes: 'Look at the session.' },
    undefined,
    context,
    true,
  );

  await copy(macbook, imac);
  imac.later();
  await imac.todos.editTodo(made.id, {
    title: 'Fix  the login',
    notes: 'Look at the\nsession.',
    revision: 0,
  });
  await copy(imac, macbook);
  expect((await macbook.todos.listTodos())[0]).toMatchObject({ ownerWrote: true });

  imac.later();
  await imac.todos.editTodo(made.id, { title: 'Fix the login page', notes: '', revision: 1 });
  await copy(imac, macbook);

  const [after] = await macbook.todos.listTodos();

  expect(after).toMatchObject({ title: 'Fix the login page' });
  expect(after).not.toHaveProperty('ownerWrote');
});

// The deploy risk: a copy without the fields, edited later, is the newest edit and wins whole.
test('an edit made later on a copy without the new fields drops them everywhere', async () => {
  const { macbook, imac } = await pair();
  const plain = { title: 'Fix the login', notes: '' };
  const made = await macbook.todos.createTodo(plain);

  await copy(macbook, imac);
  macbook.later();
  await macbook.todos.editTodo(made.id, { ...plain, ...startFields, revision: 0 });
  // An older iMac refuses that version, so it edits the copy it has.
  imac.later(120_000);
  await imac.todos.editTodo(made.id, { ...plain, title: 'Fix the login page', revision: 0 });
  await copy(imac, macbook);

  const [after] = await macbook.todos.listTodos();

  expect(after).toMatchObject({ title: 'Fix the login page' });
  expect(after).not.toContainAnyKeys(['ticket', 'project', 'start']);
});

// What a build without these fields does: it refuses that one record and keeps the rest.
test('a record with a field this build does not know is refused alone', async () => {
  const { macbook, imac } = await pair();
  const known = await macbook.todos.createTodo({ title: 'Water the plants', notes: '' });
  const unknown = await macbook.todos.createTodo({ title: 'Fix the login', notes: '' });
  const records = await macbook.records.todos.read(macbookUrl);

  const refused = await imac.records.todos.write(
    records.map((record) =>
      record.id === unknown.id
        ? { ...record, value: { ...unknown, revision: undefined, nextYear: true } }
        : record,
    ),
    imacUrl,
  );

  expect(refused).toEqual([unknown.id]);
  expect((await imac.todos.listTodos()).map(({ id }) => id)).toEqual([known.id]);
});

test('two instances completing the same repeating todo make one next occurrence', async () => {
  const { macbook, imac } = await pair();

  const made = await macbook.todos.createTodo({
    title: 'Take out the bins',
    notes: '',
    dueAt: '2099-01-05T09:00:00.000Z',
    timeZone: 'UTC',
    repeat: { kind: 'interval', every: 168, unit: 'hours' },
  });

  await copy(macbook, imac);
  await macbook.todos.completeTodo(made.id, { revision: 0 });
  imac.later();
  await imac.todos.completeTodo(made.id, { revision: 0 });
  await copy(macbook, imac);
  await copy(imac, macbook);

  for (const side of [macbook, imac]) {
    const open = (await side.todos.listTodos()).filter((todo) => !todo.completedAt);

    expect(open).toHaveLength(1);
    expect(open[0]).toMatchObject({ series: made.id, dueAt: '2099-01-12T09:00:00.000Z' });
  }
});

test('a synced event that moved brings the schedules following it along, as an edit here does', async () => {
  const { macbook, imac } = await pair();
  const event = await macbook.events.createCalendarEvent(calendarDraft);

  await copy(macbook, imac);
  macbook.later();

  const renamed = await macbook.events.editCalendarEvent(event.id, {
    ...calendarDraft,
    title: 'Planning, renamed',
    revision: 0,
  });

  await copy(macbook, imac);
  expect(imac.moved).toEqual([]);

  const time = { kind: 'all-day' as const, startDate: '2026-03-10', endDate: '2026-03-11' };

  macbook.later();
  await macbook.events.editCalendarEvent(event.id, {
    ...calendarDraft,
    title: renamed.title,
    time,
    revision: renamed.revision,
  });
  await copy(macbook, imac);

  expect(imac.moved).toEqual([{ id: event.id, before: calendarDraft.time, after: time }]);
  expect(imac.retired).toEqual([event.id]);
});

test('a change made here beats the copy it replaced, even one from an instance whose clock runs fast', async () => {
  const { macbook, imac } = await pair();
  const todo = await macbook.todos.createTodo({ title: 'Renew the domain', notes: '' });
  const gone = await macbook.todos.createTodo({ title: 'Call the plumber', notes: '' });
  const event = await macbook.events.createCalendarEvent(calendarDraft);

  await copy(macbook, imac);

  // iMac runs three minutes fast, and edits each of them.
  imac.later(3 * 60_000);
  await imac.todos.editTodo(todo.id, { title: 'Renew the domain today', notes: '', revision: 0 });
  await imac.todos.editTodo(gone.id, { title: 'Call the plumber soon', notes: '', revision: 0 });
  await imac.events.editCalendarEvent(event.id, {
    ...calendarDraft,
    title: 'Planning, iMac',
    revision: 0,
  });
  await copy(imac, macbook);

  // A minute later by MacBook's clock, MacBook changes each again.
  macbook.later();
  await macbook.todos.editTodo(todo.id, { title: 'Domain renewed', notes: '', revision: 1 });
  await macbook.todos.deleteTodo(gone.id, { revision: 1 });
  await macbook.events.editCalendarEvent(event.id, {
    ...calendarDraft,
    title: 'Planning, MacBook',
    revision: 1,
  });
  await copy(macbook, imac);
  await copy(imac, macbook);

  for (const side of [macbook, imac]) {
    expect((await side.todos.listTodos()).map((item) => item.title)).toEqual(['Domain renewed']);
    expect((await side.events.getCalendarEvent(event.id)).title).toBe('Planning, MacBook');
  }

  // And a deletion after a fast edit stays deleted.
  imac.later();
  await imac.events.editCalendarEvent(event.id, {
    ...calendarDraft,
    title: 'Planning, iMac again',
    revision: 2,
  });
  await copy(imac, macbook);
  macbook.later();
  await macbook.events.deleteCalendarEvent(event.id, { revision: 3 });
  await copy(macbook, imac);
  await copy(imac, macbook);

  for (const side of [macbook, imac])
    await expect(side.events.getCalendarEvent(event.id)).rejects.toThrow('not found');
});

const DAY = 86_400_000;

// A daily todo left a month overdue, on both instances.
const overdueDaily = async () => {
  const { macbook, imac } = await pair();

  const made = await macbook.todos.createTodo({
    title: 'Take the vitamins',
    notes: '',
    dueAt: '2026-02-01T09:00:00.000Z',
    timeZone: 'UTC',
    repeat: { kind: 'interval', every: 24, unit: 'hours' },
  });

  await copy(macbook, imac);

  return { macbook, imac, made };
};

const open = async (side: Instance) =>
  (await side.todos.listTodos()).filter((todo) => !todo.completedAt);

// By id, since the list holds open todos and this one may be completed.
const revision = async (side: Instance, id: string) => ({
  revision: (await side.todos.findTodos([id])).items[0]?.revision ?? -1,
});

test('instances completing an overdue repeating todo days apart make one next occurrence', async () => {
  const { macbook, imac, made } = await overdueDaily();

  await macbook.todos.completeTodo(made.id, { revision: 0 });
  imac.later(3 * DAY);
  await imac.todos.completeTodo(made.id, { revision: 0 });
  await copy(macbook, imac);
  await copy(imac, macbook);

  for (const side of [macbook, imac]) {
    const next = await open(side);

    // The date after the one completed, not the first one still ahead.
    expect(next).toHaveLength(1);
    expect(next[0]).toMatchObject({ series: made.id, dueAt: '2026-02-02T09:00:00.000Z' });
  }
});

test('a later completion elsewhere neither undoes an edit to the next occurrence nor brings one back', async () => {
  const { macbook, imac, made } = await overdueDaily();

  await macbook.todos.completeTodo(made.id, { revision: 0 });

  const [next] = await open(macbook);

  macbook.later();
  await macbook.todos.editTodo(next?.id ?? '', {
    title: 'Take the vitamins with breakfast',
    notes: '',
    dueAt: next?.dueAt,
    timeZone: 'UTC',
    repeat: next?.repeat,
    revision: 0,
  });

  // iMac was away, and completes its copy a day after.
  imac.later(DAY);
  await imac.todos.completeTodo(made.id, { revision: 0 });
  await copy(imac, macbook);
  await copy(macbook, imac);

  for (const side of [macbook, imac])
    expect((await open(side)).map((todo) => todo.title)).toEqual([
      'Take the vitamins with breakfast',
    ]);

  // Deleted here, it stays deleted against a copy completed later, and completing again here.
  macbook.later();
  await macbook.todos.deleteTodo(next?.id ?? '', await revision(macbook, next?.id ?? ''));
  await macbook.todos.reopenTodo(made.id, await revision(macbook, made.id));
  macbook.later();
  await macbook.todos.completeTodo(made.id, await revision(macbook, made.id));
  await copy(imac, macbook);
  await copy(macbook, imac);

  for (const side of [macbook, imac]) expect(await open(side)).toEqual([]);
});

test('a record that doesn’t read, or doesn’t match its own id or time, is left out', async () => {
  const { macbook } = await pair();
  const id = 'todo-00000000-0000-4000-8000-000000000001';
  const at = Date.parse('2026-03-01T12:00:00.000Z');
  const value = { id, title: 'Fine', notes: '', createdAt: '2026-03-01T12:00:00.000Z' };

  await macbook.records.todos.write(
    [
      { id, at, value: { ...value, title: '', updatedAt: '2026-03-01T12:00:00.000Z' } },
      { id, at, value: { ...value, updatedAt: '2026-03-01T13:00:00.000Z' } },
      { id: 'todo-other', at, value: { ...value, updatedAt: '2026-03-01T12:00:00.000Z' } },
    ],
    macbookUrl,
  );

  expect(await macbook.todos.listTodos()).toEqual([]);
});

test('a record that reads, names itself and was edited when it says is kept as this owner’s', async () => {
  const { macbook } = await pair();
  const id = 'todo-00000000-0000-4000-8000-000000000001';
  const at = Date.parse('2026-03-01T12:00:00.000Z');

  const value = {
    id,
    title: 'Fine',
    notes: '',
    createdAt: '2026-03-01T12:00:00.000Z',
    updatedAt: '2026-03-01T12:00:00.000Z',
  };

  expect(await macbook.records.todos.write([{ id, at, value }], macbookUrl)).toEqual([]);
  expect(await macbook.todos.listTodos()).toEqual([{ ...value, revision: 0 }]);
});

test('a tombstone that can’t be dated or names no todo is refused, and the rest still go in', async () => {
  const { macbook } = await pair();
  const id = 'todo-00000000-0000-4000-8000-000000000001';
  const far = 'todo-00000000-0000-4000-8000-000000000002';
  const at = Date.parse('2026-03-01T12:00:00.000Z');
  const updatedAt = '2026-03-01T12:00:00.000Z';
  const value = { id, title: 'Fine', notes: '', createdAt: updatedAt, updatedAt };

  const refused = await macbook.records.todos.write(
    [
      { id: far, at: 9e15, deleted: true },
      { id: 'event-00000000-0000-4000-8000-000000000003', at, deleted: true },
      { id, at, value },
    ],
    macbookUrl,
  );

  expect(refused).toEqual([far, 'event-00000000-0000-4000-8000-000000000003']);
  expect((await macbook.todos.listTodos()).map((todo) => todo.id)).toEqual([id]);
  expect(await macbook.records.todos.read(macbookUrl)).toEqual([{ id, at, value }]);
});

test('a todo completed long ago syncs both ways as completed, never as deleted or new', async () => {
  const { macbook, imac } = await pair();
  const made = await macbook.todos.createTodo({ title: 'Renew the passport', notes: '' });

  await macbook.todos.completeTodo(made.id, { revision: 0 });
  await copy(macbook, imac);

  // Weeks on, past the week the dashboard carries completed ones for, each syncs the other again.
  for (const side of [macbook, imac]) side.later(30 * DAY);

  await copy(imac, macbook);
  await copy(macbook, imac);

  for (const side of [macbook, imac]) {
    expect(await side.todos.listTodos()).toEqual([]);
    expect((await side.todos.findTodos([made.id])).items).toEqual([
      expect.objectContaining({ id: made.id, completedAt: expect.any(String) }),
    ]);
    expect(await side.records.todos.read(side.url)).toEqual([
      expect.objectContaining({ id: made.id }),
    ]);
    expect(await side.records.todos.read(side.url)).not.toContainEqual(
      expect.objectContaining({ deleted: true }),
    );
  }
});
