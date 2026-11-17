import { afterEach, expect, test } from 'bun:test';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { LINK_TODO_PATH } from '@visor/shared/link';
import type { Todo, TodoInput } from '@visor/shared/todo-list';

import {
  checkouts,
  closePeers,
  context,
  itemOf,
  MAC,
  openMac,
  openTower,
  peers,
  settle,
  TOWER,
} from '@/server/orchestration/peer-runs.fixture';
import { createLinkedRecords } from '@/server/planning/linked-records';
import type { Application } from '@/server/runtime/application';
import { loadConfig } from '@/server/runtime/config.fixture';

import { TodoListDoc } from './documents';

afterEach(closePeers);

// The owner an instance makes synced to-dos theirs, as its sync does.
const ownerOf = async (app: Application) => {
  const made = await app.todos.createTodo({ title: 'Owner', notes: '' });
  const stored = (await app.harness.snapshot(TodoListDoc, app.root.id, context))?.todos[made.id];

  await app.todos.deleteTodo(made.id, { revision: 0 });

  if (!stored) throw new Error('No owner.');

  return stored.owner;
};

const recordsOf = async (app: Application) =>
  createLinkedRecords({
    harness: () => app.harness,
    root: () => app.root,
    context,
    owner: await ownerOf(app),
  }).todos;

/** Tower's to-dos copied to Mac, as a sync round would, each changed first by `change`. */
const sync = async (tower: Application, mac: Application, change = (todo: object) => todo) => {
  const from = await recordsOf(tower);
  const records = await from.read(TOWER);

  await (
    await recordsOf(mac)
  ).write(
    records.map((record) =>
      record.value && typeof record.value === 'object'
        ? { ...record, value: change(record.value) }
        : record,
    ),
    MAC,
  );
};

const pair = async () => {
  const { tower: home, mac: there } = await checkouts();
  const mac = await openMac(there);
  const tower = await openTower(home);

  return { tower, mac };
};

// A to-do the owner wrote on Tower, to start on Mac.
const onMac = (tower: Application, input: Partial<TodoInput> = {}) =>
  tower.todos.createTodo(
    { title: 'Tidy the site', notes: '', start: { instance: MAC }, ...input },
    undefined,
    context,
    true,
  );

const press = (app: Application, todo: Pick<Todo, 'id' | 'revision'>) =>
  app.todos.startTodo(todo.id, { revision: todo.revision });

const chatsOf = async (app: Application) => (await app.dashboard()).chats ?? [];

test("only a linked member's key reaches the peer to-do route", async () => {
  await pair();

  const serve = peers.get(MAC);

  const unsigned = await serve?.(
    new Request(`${MAC}${LINK_TODO_PATH}`, {
      method: 'POST',
      body: JSON.stringify({ action: 'look', todo: 'todo-12345678-1234-4234-8234-123456789abc' }),
    }),
  );

  expect(unsigned?.status).toBe(401);
});

test('Start on Mac runs there, never here, and a retry answers the same chat', async () => {
  const { tower, mac } = await pair();
  const todo = await onMac(tower);

  await sync(tower, mac);
  // Syncing it starts nothing: only a press does.
  expect(await chatsOf(mac)).toEqual([]);

  const started = await press(tower, todo);

  expect(started).toMatchObject({ on: MAC, key: expect.stringMatching(/^chat-/) });
  expect((await itemOf(mac, started.key)).item).toBeDefined();
  expect((await itemOf(tower, started.key)).item).toBeUndefined();
  await settle(mac, started.key);
  expect(await press(tower, todo)).toMatchObject({ key: started.key, on: MAC });
  expect(await chatsOf(mac)).toHaveLength(1);
  expect(await chatsOf(tower)).toHaveLength(0);

  // Mac's record of it comes back naming Mac, and Tower then reads its progress there.
  const back = await (await recordsOf(mac)).read(MAC);

  await (await recordsOf(tower)).write(back, TOWER);
  expect(await tower.todos.todoProgress(todo.id)).toMatchObject({ key: started.key });
});

test("Mac starts nothing for a to-do it lacks, holds at another version, or can't be asked about", async () => {
  const { tower, mac } = await pair();
  const unsynced = await onMac(tower);

  await expect(press(tower, unsynced)).rejects.toThrow("Mac: It hasn't got this to-do.");

  const todo = await onMac(tower, { title: 'Tidy the docs' });

  await sync(tower, mac);
  await tower.todos.editTodo(todo.id, {
    title: 'Tidy the docs today',
    notes: '',
    start: { instance: MAC },
    revision: 0,
  });
  await expect(press(tower, { ...todo, revision: 1 })).rejects.toThrow('another version');

  const serve = peers.get(MAC);

  peers.set(MAC, () => new Response('404 Not Found', { status: 404 }));
  await expect(press(tower, { ...todo, revision: 1 })).rejects.toThrow(
    'Mac needs updating before it can start to-dos.',
  );
  peers.delete(MAC);
  await expect(press(tower, { ...todo, revision: 1 })).rejects.toThrow("Mac doesn't answer.");

  if (serve) peers.set(MAC, serve);

  expect(await chatsOf(mac)).toEqual([]);
  expect(await chatsOf(tower)).toEqual([]);
});

test("Mac reads the text by its own copy's marker, and never sends the press on again", async () => {
  const { tower, mac } = await pair();
  const skill = join(loadConfig().skillsRoot, 'tidy');

  await mkdir(skill, { recursive: true });
  await writeFile(
    join(skill, 'SKILL.md'),
    '---\nname: tidy\ndescription: Use tidy to tidy.\n---\n\nTidy every file you touch.\n',
  );

  const todo = await onMac(tower, { title: '/skill:tidy the site' });

  // Mac's copy says an agent wrote it, and names Tower to run it.
  await sync(tower, mac, ({ ownerWrote: _ownerWrote, ...value }: { ownerWrote?: true }) => ({
    ...value,
    start: { instance: TOWER },
  }));

  const started = await press(tower, todo);

  await settle(mac, started.key);
  expect((await itemOf(mac, started.key)).item?.description).toBe('/skill:tidy the site');
  expect(await chatsOf(tower)).toEqual([]);
});

test('work already going here answers here, even once another instance is chosen', async () => {
  const { tower, mac } = await pair();

  const todo = await tower.todos.createTodo(
    { title: 'Tidy the site', notes: '' },
    undefined,
    context,
    true,
  );

  const here = await press(tower, todo);

  await settle(tower, here.key);

  const chosen = await tower.todos.editTodo(todo.id, {
    title: todo.title,
    notes: '',
    start: { instance: MAC },
    revision: here.todo.revision,
  });

  await sync(tower, mac);
  expect(await press(tower, chosen)).toEqual({ todo: chosen, key: here.key });
  expect(await chatsOf(mac)).toEqual([]);
});

test("Mac works in its own checkout of the project's repository, and refuses without one", async () => {
  const { tower: home, mac: there } = await checkouts();
  const mac = await openMac(there);
  const tower = await openTower(home);
  const todo = await onMac(tower, { project: home });

  await sync(tower, mac);

  const started = await press(tower, todo);

  expect((await itemOf(mac, started.key)).item).toMatchObject({ sourceRepo: there });
  await settle(mac, started.key);
});

test('a ticket Start already ran on Tower answers there from Mac, not twice', async () => {
  const { tower, mac } = await pair();
  const todo = await tower.todos.createTodo({ title: 'Split it', notes: '', ticket: 'PROJ-1' });
  const here = await press(tower, todo);

  expect(here).toMatchObject({ key: 'PROJ-1' });
  await sync(tower, mac);

  const [copy] = await mac.todos.listTodos();

  expect(copy).toMatchObject({ started: { key: 'PROJ-1', on: TOWER } });
  expect(await press(mac, copy ?? todo)).toMatchObject({ key: 'PROJ-1', on: TOWER });
  expect((await itemOf(mac, 'PROJ-1')).item).toBeUndefined();
});

test("Mac refuses a project whose repository it hasn't got", async () => {
  const { tower: home } = await checkouts();
  const mac = await openMac(undefined);
  const tower = await openTower(home);
  const todo = await onMac(tower, { project: home });

  await sync(tower, mac);
  await expect(press(tower, todo)).rejects.toThrow(
    "Mac: It doesn't have this to-do's project repository.",
  );
  expect(await chatsOf(mac)).toEqual([]);
});
