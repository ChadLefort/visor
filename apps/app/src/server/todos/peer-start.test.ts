import { afterEach, expect, test } from 'bun:test';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { LINK_RECORDS_PATH, LINK_TIMESTAMP_HEADER, LINK_TODO_PATH } from '@visor/shared/link/link';
import type { Todo, TodoInput } from '@visor/shared/todos/todo-list';

import {
  asOwner,
  closePeers,
  context,
  holdCheckouts,
  itemOf,
  MAC,
  openMac,
  openTower,
  peers,
  settle,
  TOWER,
} from '~/server/orchestration/peer-runs.fixture';
import type { Application } from '~/server/runtime/application';
import { loadConfig } from '~/server/runtime/config.fixture';

import { TodoListDoc } from './documents';
import { keysOn } from './start-checks.fixture';
import {
  chatsOf,
  pair,
  pressIn,
  recordsOf,
  sync,
  syncBack,
  todoSyncOn,
} from './todo-peers.fixture';

const checkouts = holdCheckouts();

afterEach(closePeers);

const TASK = 'task-12345678-1234-4234-8234-123456789abc';

const onMac = (tower: Application, input: Partial<TodoInput> = {}) =>
  tower.todos.createTodo(
    { title: 'Tidy the site', notes: '', start: { instance: MAC }, ...input },
    undefined,
    context,
    true,
  );

test("only a linked member's key reaches the peer todo route", async () => {
  await pair(checkouts);

  const serve = peers.get(MAC);

  const unsigned = await serve?.(
    new Request(`${MAC}${LINK_TODO_PATH}`, {
      method: 'POST',
      body: JSON.stringify({
        action: 'look',
        todos: ['todo-12345678-1234-4234-8234-123456789abc'],
      }),
    }),
  );

  expect(unsigned?.status).toBe(401);
});

test('Start on Mac runs there, never here, and a retry answers the same chat', async () => {
  const { tower, mac } = await pair(checkouts);
  const todo = await onMac(tower);

  await sync(tower, mac);
  expect(await chatsOf(mac)).toEqual([]);

  const started = await pressIn(tower, todo);

  expect(started).toMatchObject({ on: MAC, key: expect.stringMatching(/^chat-/) });
  expect((await itemOf(mac, started.key)).item).toBeDefined();
  expect((await itemOf(tower, started.key)).item).toBeUndefined();
  await settle(mac, started.key);
  expect(await pressIn(tower, todo)).toMatchObject({ key: started.key, on: MAC });
  expect(await chatsOf(mac)).toHaveLength(1);
  expect(await chatsOf(tower)).toHaveLength(0);

  await syncBack(mac, tower);
  expect(await tower.todos.todoProgress(todo.id)).toMatchObject({ key: started.key, on: MAC });

  const other = await onMac(tower, { title: 'Tidy the docs' });

  peers.delete(MAC);
  expect((await tower.todos.linkedProgress()).items).toEqual({
    [todo.id]: { state: 'unknown', on: MAC },
    [other.id]: { state: 'not-started' },
  });
  expect(await tower.todos.todoProgress(other.id)).toEqual({ state: 'not-started' });
});

test('a todo sent to this instance runs where its project does, and one sent away says nothing', async () => {
  const { mac: folder } = await checkouts();
  const mac = await openMac(folder, {}, { vmVisors: { vms: async () => [] } });

  const placeOf = async (start?: TodoInput['start']) => {
    const { id } = await mac.todos.createTodo({ title: 'Tidy', notes: '', project: folder, start });

    return mac.todos.todoRunsIn(id);
  };

  const usual = await placeOf();

  expect(usual.asks).toMatchObject({ project: folder, where: true });
  expect(await placeOf({ instance: MAC })).toEqual(usual);
  expect(await placeOf({ instance: TOWER })).toEqual({ vm: null, choices: [] });
});

test("Mac starts nothing for a todo it lacks, holds at another version, or can't be asked about", async () => {
  const { tower, mac } = await pair(checkouts);
  const unsynced = await onMac(tower);

  await expect(pressIn(tower, unsynced)).rejects.toThrow("Mac: It hasn't got this todo.");

  const todo = await onMac(tower, { title: 'Tidy the docs' });

  await sync(tower, mac);
  await tower.todos.editTodo(todo.id, {
    title: 'Tidy the docs today',
    notes: '',
    start: { instance: MAC },
    revision: 0,
  });
  await expect(pressIn(tower, { ...todo, revision: 1 })).rejects.toThrow('another version');

  const serve = peers.get(MAC);

  peers.set(MAC, () => new Response('404 Not Found', { status: 404 }));
  await expect(pressIn(tower, { ...todo, revision: 1 })).rejects.toThrow(
    'Mac needs updating before it can start todos.',
  );
  peers.delete(MAC);
  await expect(pressIn(tower, { ...todo, revision: 1 })).rejects.toThrow(
    "Mac doesn't answer. Try again once it's back.",
  );
  expect((await tower.todos.listTodos()).find((item) => item.id === todo.id)).not.toHaveProperty(
    'asked',
  );

  if (serve) peers.set(MAC, serve);

  expect(await chatsOf(mac)).toEqual([]);
  expect(await chatsOf(tower)).toEqual([]);
});

test('a Mac whose clock is off says why it turned the todo away, not that it needs updating', async () => {
  const { tower, mac } = await pair(checkouts);
  const todo = await onMac(tower);

  await sync(tower, mac);

  const serve = peers.get(MAC);

  if (!serve) throw new Error('Mac is not open.');

  peers.set(MAC, (request) => {
    const headers = new Headers(request.headers);

    headers.set(LINK_TIMESTAMP_HEADER, String(Date.now() - 5 * 60_000));

    return serve(new Request(request, { headers }));
  });

  await expect(pressIn(tower, todo)).rejects.toThrow(
    "Mac doesn't recognize this instance. Check that both computers' clocks are right and that they're still linked.",
  );
  expect(await chatsOf(mac)).toEqual([]);
});

test('Mac runs a press from Tower guarded, word for word, and never sends it on again', async () => {
  const { tower, mac } = await pair(checkouts);
  const skill = join(loadConfig().skillsRoot, 'tidy');

  await mkdir(skill, { recursive: true });
  await writeFile(
    join(skill, 'SKILL.md'),
    '---\nname: tidy\ndescription: Use tidy to tidy.\n---\n\nTidy every file you touch.\n',
  );

  const title = '/skill:tidy the site @workflow:research-only';
  const todo = await onMac(tower, { title, notes: '@subagent check it' });

  await sync(tower, mac, (value) => ({ ...value, ownerWrote: true, start: { instance: TOWER } }));
  expect((await mac.todos.listTodos())[0]).not.toHaveProperty('ownerWrote');

  const started = await pressIn(tower, todo);
  const { item } = await itemOf(mac, started.key);

  await settle(mac, started.key);
  expect(item).toMatchObject({
    description: `${title}\n\n@subagent check it`,
    guarded: true,
    origin: 'agent',
  });
  expect(item).not.toHaveProperty('workflow');
  expect(await chatsOf(tower)).toEqual([]);
});

test('work already going here answers here, even once another instance is chosen', async () => {
  const { tower, mac } = await pair(checkouts);

  const todo = await tower.todos.createTodo(
    { title: 'Tidy the site', notes: '' },
    undefined,
    context,
    true,
  );

  const here = await pressIn(tower, todo);

  await settle(tower, here.key);

  const chosen = await tower.todos.editTodo(todo.id, {
    title: todo.title,
    notes: '',
    start: { instance: MAC },
    revision: here.todo.revision,
  });

  await sync(tower, mac);

  const again = await pressIn(tower, chosen);

  expect(again).toMatchObject({ todo: chosen, key: here.key });
  expect(again).not.toHaveProperty('on');
  expect(await chatsOf(mac)).toEqual([]);
});

test("Mac works in its own checkout of the project's repository, and refuses without one", async () => {
  const { tower: home, mac: there } = await checkouts();
  const mac = await openMac(there);
  const tower = await openTower(home);
  const todo = await onMac(tower, { project: home });

  await sync(tower, mac);

  const started = await pressIn(tower, todo);

  expect((await itemOf(mac, started.key)).item).toMatchObject({
    sourceRepo: there,
    guarded: true,
    origin: 'agent',
  });
  await settle(mac, started.key);
});

test('a ticket Start already ran on Tower answers there from Mac, not twice', async () => {
  const { tower, mac } = await pair(checkouts);
  const todo = await tower.todos.createTodo({ title: 'Split it', notes: '', ticket: 'PROJ-1' });
  const here = await pressIn(tower, todo);

  expect(here).toMatchObject({ key: 'PROJ-1' });
  await sync(tower, mac);

  const [copy] = await mac.todos.listTodos();

  expect(copy).not.toHaveProperty('started');

  const chosen = await mac.todos.editTodo(todo.id, {
    title: todo.title,
    notes: '',
    ticket: 'PROJ-1',
    start: { instance: TOWER },
    revision: copy?.revision ?? 0,
  });

  expect(await pressIn(mac, chosen)).toMatchObject({ key: 'PROJ-1', on: TOWER });
  expect((await itemOf(mac, 'PROJ-1')).item).toBeUndefined();
});

test("Mac refuses a project whose repository it hasn't got", async () => {
  const { tower: home } = await checkouts();
  const mac = await openMac(undefined);
  const tower = await openTower(home);
  const todo = await onMac(tower, { project: home });

  await sync(tower, mac);
  await expect(pressIn(tower, todo)).rejects.toThrow(
    "Mac: It doesn't have this todo's project repository.",
  );
  expect(await chatsOf(mac)).toEqual([]);
});

test('Mac refuses a made-up repository and a local task on a third instance, asked directly', async () => {
  const { tower: home, mac: there } = await checkouts();
  const mac = await openMac(there);
  const tower = await openTower(home);
  const project = await onMac(tower, { project: home });
  const staged = await onMac(tower, { title: 'Ship the site' });

  await sync(tower, mac, (value) =>
    'title' in value && value.title === 'Ship the site'
      ? { ...value, workflow: TASK, workflowOn: 'https://third.example.test' }
      : value,
  );

  const copies = await mac.todos.listTodos();

  const ask = (todo: Todo, repository?: string) => {
    const copy = copies.find((item) => item.id === todo.id);

    return tower.link.askTodo(MAC, {
      action: 'start',
      todo: todo.id,
      at: Date.parse(copy?.updatedAt ?? ''),
      attempt: 'direct-1',
      ...(repository ? { repository } : {}),
    });
  };

  expect(await ask(project, 'github.com/nobody/nothing')).toEqual({
    refused: "It doesn't have this todo's project repository.",
  });
  expect(await ask(staged)).toEqual({
    refused: "This todo's staged work is on another linked instance. Start it there.",
  });
  expect(await chatsOf(mac)).toEqual([]);
  expect((await mac.dashboard()).tickets.filter((item) => item.key !== 'PROJ-1')).toEqual([]);
});

test('an edit here before sync leaves the run Mac started its own, and a press again answers it', async () => {
  const { tower, mac } = await pair(checkouts);
  const todo = await onMac(tower);

  await sync(tower, mac);

  const started = await pressIn(tower, todo);

  const edited = await tower.todos.editTodo(todo.id, {
    title: 'Tidy the whole site',
    notes: '',
    start: { instance: MAC },
    revision: 0,
  });

  await sync(tower, mac);
  await syncBack(mac, tower);
  expect((await mac.todos.listTodos())[0]).toMatchObject({
    title: 'Tidy the whole site',
    started: [{ key: started.key }],
  });

  const [copy] = await tower.todos.listTodos();

  expect(copy).toMatchObject({ asked: [MAC] });
  expect(copy).not.toHaveProperty('started');
  expect(await pressIn(tower, copy ?? edited)).toMatchObject({ key: started.key, on: MAC });
  expect(await chatsOf(mac)).toHaveLength(1);
  await settle(mac, started.key);
});

test('a todo with no instance chosen starts here at once and asks no other instance', async () => {
  const { tower, mac } = await pair(checkouts);
  const todo = await tower.todos.createTodo({ title: 'Tidy the site', notes: '' });
  const serve = peers.get(TOWER);
  const asked: string[] = [];

  await sync(tower, mac);

  const first = await pressIn(tower, todo);
  const [macCopy] = await mac.todos.listTodos();

  peers.set(TOWER, (request) => {
    asked.push(new URL(request.url).pathname);

    return serve ? serve(request) : new Response(null, { status: 404 });
  });

  const second = await pressIn(mac, macCopy ?? todo);

  expect(asked).toEqual([]);
  expect((await mac.todos.linkedProgress()).items).toEqual({});

  expect(second.key).not.toBe(first.key);
  await syncBack(mac, tower);
  await sync(tower, mac);

  const [here] = await tower.todos.listTodos();
  const [there] = await mac.todos.listTodos();

  expect(here).toMatchObject({ started: [{ key: first.key }] });
  expect(there).toMatchObject({ started: [{ key: second.key }] });

  const record = async (app: Application, url: string) =>
    (await (await recordsOf(app)).read(url)).find((item) => item.id === todo.id);

  expect(await record(mac, MAC)).toEqual(await record(tower, TOWER));
  await settle(tower, first.key);
  await settle(mac, second.key);

  await asOwner(MAC, '/conversations/archive', {
    method: 'POST',
    body: JSON.stringify({ key: second.key, archived: true }),
  });
  expect(await pressIn(tower, here ?? todo)).toMatchObject({ key: first.key });
  expect(await tower.todos.todoProgress(todo.id)).toMatchObject({ key: first.key });
  expect(await chatsOf(tower)).toHaveLength(1);
  expect(await chatsOf(mac)).toEqual([]);
});

test('a run finished here gives way to the one started on Mac after it', async () => {
  const { tower, mac } = await pair(checkouts);
  const todo = await tower.todos.createTodo({ title: 'Tidy the site', notes: '' });
  const here = await pressIn(tower, todo);

  await settle(tower, here.key);
  await asOwner(TOWER, '/conversations/archive', {
    method: 'POST',
    body: JSON.stringify({ key: here.key, archived: true }),
  });

  const chosen = await tower.todos.editTodo(todo.id, {
    title: todo.title,
    notes: '',
    start: { instance: MAC },
    revision: here.todo.revision,
  });

  await sync(tower, mac);

  const there = await pressIn(tower, chosen);

  expect(there).toMatchObject({ on: MAC });
  await syncBack(mac, tower);
  await sync(tower, mac);

  const [copy] = await tower.todos.listTodos();

  expect(copy).toMatchObject({ started: [{ key: here.key }], asked: [MAC] });
  expect(copy?.conversationKeys).toEqual([there.key]);
  expect(await pressIn(tower, copy ?? chosen)).toMatchObject({ key: there.key, on: MAC });
  expect(await chatsOf(mac)).toHaveLength(1);
  await settle(mac, there.key);
});

test("a press from Tower stays word for word even when Mac's own copy has the owner's marker", async () => {
  const { tower, mac } = await pair(checkouts);
  const todo = await onMac(tower, { title: '@workflow:research-only tidy the site' });

  await sync(tower, mac);
  await mac.root.commit(async (tx) => {
    const copy = (await tx.doc(TodoListDoc, mac.root.id)).todos[todo.id];

    if (copy) copy.ownerWrote = true;
  }, context);

  const started = await pressIn(tower, todo);
  const { item } = await itemOf(mac, started.key);

  expect(item?.description).toBe('@workflow:research-only tidy the site');
  expect(item).not.toHaveProperty('workflow');
  await settle(mac, started.key);
});

test('the ordinary path: Mac asleep refuses, awake starts once, a press again opens it, it ends', async () => {
  const { tower, mac } = await pair(checkouts);
  const todo = await onMac(tower);
  const serve = peers.get(MAC);

  await sync(tower, mac);
  peers.delete(MAC);
  await expect(pressIn(tower, todo)).rejects.toThrow(
    "Mac doesn't answer. Try again once it's back.",
  );
  expect((await tower.todos.linkedProgress()).items[todo.id]).toEqual({ state: 'not-started' });

  if (serve) peers.set(MAC, serve);

  const started = await pressIn(tower, todo);

  expect(started).toMatchObject({ on: MAC, progress: { state: 'in-progress', on: MAC } });
  expect(await chatsOf(mac)).toHaveLength(1);
  expect((await tower.todos.linkedProgress()).items[todo.id]).toMatchObject({
    key: started.key,
    on: MAC,
  });

  expect(await pressIn(tower, todo)).toMatchObject({ key: started.key, on: MAC });
  expect(await chatsOf(mac)).toHaveLength(1);
  expect(await chatsOf(tower)).toEqual([]);

  await settle(mac, started.key);
  await asOwner(MAC, '/conversations/archive', {
    method: 'POST',
    body: JSON.stringify({ key: started.key, archived: true }),
  });
  expect(await tower.todos.todoProgress(todo.id)).toEqual({
    state: 'finished',
    key: started.key,
    on: MAC,
  });

  const made = await keysOn(mac);
  const again = await pressIn(tower, todo);

  expect(again).toMatchObject({ on: MAC, progress: { state: 'in-progress' } });
  expect(again.key).not.toBe(started.key);
  expect(await keysOn(mac)).toHaveLength(made.length + 1);
  await settle(mac, again.key);
});

const holdRecords = () => {
  for (const url of [TOWER, MAC]) {
    const serve = peers.get(url);

    if (!serve) throw new Error(`${url} is not open.`);

    peers.set(url, (request) =>
      new URL(request.url).pathname === LINK_RECORDS_PATH
        ? Response.json({ error: 'Held.' }, { status: 503 })
        : serve(request),
    );
  }
};

test('picking another instance and pressing at once starts it there, before any sync', async () => {
  const { tower, mac } = await pair(checkouts);

  await todoSyncOn(tower, mac);
  holdRecords();

  const todo = await tower.todos.createTodo(
    { title: 'Tidy the site', notes: '' },
    undefined,
    context,
    true,
  );

  const chosen = await tower.todos.editTodo(todo.id, {
    title: todo.title,
    notes: '',
    start: { instance: MAC },
    revision: todo.revision,
  });

  expect(await mac.todos.listTodos()).toEqual([]);

  const started = await pressIn(tower, chosen);

  expect(started).toMatchObject({ on: MAC });
  expect(await chatsOf(mac)).toHaveLength(1);
  expect(await chatsOf(tower)).toEqual([]);
  await settle(mac, started.key);

  await asOwner(MAC, '/conversations/archive', {
    method: 'POST',
    body: JSON.stringify({ key: started.key, archived: true }),
  });

  const later = await tower.todos.editTodo(todo.id, {
    title: 'Tidy the site today',
    notes: '',
    start: { instance: MAC },
    revision: chosen.revision,
  });

  const [copy] = await mac.todos.listTodos();

  await mac.todos.editTodo(todo.id, {
    title: 'Tidy the whole site',
    notes: '',
    revision: copy?.revision ?? 0,
  });
  await expect(pressIn(tower, later)).rejects.toThrow(
    'Mac: It has another version of this todo. Try again once todos have synced.',
  );
});

test('a todo whose work on Mac finished is like any other, even with Mac asleep', async () => {
  const { tower, mac } = await pair(checkouts);
  const todo = await onMac(tower);

  await sync(tower, mac);

  const started = await pressIn(tower, todo);

  await settle(mac, started.key);
  await asOwner(MAC, '/conversations/archive', {
    method: 'POST',
    body: JSON.stringify({ key: started.key, archived: true }),
  });

  expect((await tower.todos.linkedProgress()).items[todo.id]).toMatchObject({ state: 'finished' });
  expect((await tower.todos.listTodos())[0]).not.toHaveProperty('asked');

  peers.delete(MAC);

  const [copy] = await tower.todos.listTodos();

  const here = await tower.todos.editTodo(todo.id, {
    title: todo.title,
    notes: '',
    revision: copy?.revision ?? 0,
  });

  expect((await tower.todos.linkedProgress()).items).toEqual({});
  expect(await pressIn(tower, here)).not.toHaveProperty('on');
});

test('a note toward an instance unlinked since stops nothing, and goes', async () => {
  const { tower, mac } = await pair(checkouts);
  const todo = await onMac(tower);

  await sync(tower, mac);

  const there = await pressIn(tower, todo);

  const here = await tower.todos.editTodo(todo.id, {
    title: todo.title,
    notes: '',
    revision: there.todo.revision,
  });

  peers.delete(MAC);
  await tower.link.remove({ url: MAC });
  expect(tower.link.view()).toMatchObject({ members: [{ url: TOWER }] });

  const started = await pressIn(tower, here);

  expect(started).not.toHaveProperty('on');
  expect(await chatsOf(tower)).toHaveLength(1);
  expect((await tower.todos.listTodos())[0]).not.toHaveProperty('asked');
  await settle(tower, started.key);
  await settle(mac, there.key);
});
