import { afterEach, expect, test, vi } from 'bun:test';

import { configure, getConfig } from '@logtape/logtape';
import type { LogRecord } from '@logtape/logtape';
import {
  LINK_ACCEPT_PATH,
  LINK_INSTANCE_HEADER,
  LINK_LINE_PATH,
  LINK_MEMBERSHIP_PATH,
  LINK_NOW_PATH,
  LINK_RECORDS_PATH,
  LINK_SYNC_PATH,
  LINK_VERSION,
} from '@visor/shared/link/link';
import { SSE_STALE_MS } from '@visor/shared/streams/transport';
import { eventually } from '@visor/testing/eventually.fixture';

import { HEARTBEAT_MS } from '~/lib/http/response.server';
import { createMemorySecretRows } from '~/server/database/secret-rows';

import type { LinkCaller } from './group-document';
import { quietLinkParts, receivedCall } from './link-state.fixture';
import type { RecordKind, RecordStore, SyncRecord } from './record-store';
import { isNewerRecord, parseRecordsRequest } from './records';
import { createLinkService, parseChange } from './service';
import { parseExchange } from './trade';

const cleanups: (() => unknown)[] = [];

afterEach(async () => {
  vi.useRealTimers();

  for (const close of cleanups.splice(0)) await close();
});

const captureLogs = async () => {
  const logging = getConfig();
  const records: LogRecord[] = [];

  await configure({
    sinks: { capture: (record) => void records.push(record) },
    loggers: [
      { category: ['visor', 'link', 'records'], sinks: ['capture'], lowestLevel: 'info' },
      { category: ['logtape', 'meta'], lowestLevel: 'warning' },
    ],
    reset: true,
  });

  cleanups.push(() => logging && configure({ ...logging, reset: true }));

  return records;
};

type Copies = Record<RecordKind, Map<string, SyncRecord>>;

const memoryStore = (copies: Map<string, SyncRecord>, wrote: () => unknown): RecordStore => ({
  read: async () => [...copies.values()],
  write: async (records) => {
    const refused: string[] = [];

    for (const record of records) {
      if (!isNewerRecord(record, copies.get(record.id))) continue;

      if (record.id.startsWith('unreadable-')) refused.push(record.id);
      else {
        copies.set(record.id, record);
        void wrote();
      }
    }

    return refused;
  },
});

type Node = {
  url: string;
  online: boolean;
  asleep?: boolean;
  older?: boolean;
  lines: Set<() => void>;
  copies: Copies;
  service: ReturnType<typeof createLinkService>;
};

const group = () => {
  const nodes = new Map<string, Node>();
  const replies = { rewrite: (reply: unknown): unknown => reply };
  const calls: string[] = [];
  let clock = 1000;

  const fetcher = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(
      typeof input === 'string' ? input : input instanceof URL ? input.href : input.url,
    );

    const node = nodes.get(url.origin);

    calls.push(url.pathname);

    const from = new Headers(init?.headers).get(LINK_INSTANCE_HEADER);

    if (!node?.online || node.asleep || nodes.get(from ?? '')?.asleep) {
      throw new TypeError('fetch failed');
    }

    if (node.older && url.pathname === LINK_LINE_PATH) {
      return Response.json({ error: 'Endpoint not found.' }, { status: 404 });
    }

    if (url.pathname === LINK_ACCEPT_PATH) {
      return Response.json(
        await node.service.accept(JSON.parse(typeof init?.body === 'string' ? init.body : '')),
      );
    }

    const { caller, body } = receivedCall(node.service, input, init);

    if (caller && url.pathname === LINK_LINE_PATH) {
      const request = new Request(url, { method: 'POST', signal: init?.signal });

      return node.service.openLine(caller, request, { streams: node.lines });
    }

    const routes: Record<string, (from: LinkCaller) => Promise<unknown>> = {
      [LINK_SYNC_PATH]: (from) => node.service.receive(from, parseExchange(body)),
      [LINK_MEMBERSHIP_PATH]: (from) => node.service.change(from, parseChange(body)),
      [LINK_NOW_PATH]: (from) => node.service.nowFor(from.url),
      [LINK_RECORDS_PATH]: () => node.service.records(parseRecordsRequest(body)),
    };

    const answered = caller ? await routes[url.pathname]?.(caller) : undefined;
    const reply = url.pathname === LINK_RECORDS_PATH ? await replies.rewrite(answered) : answered;

    return reply ? Response.json(reply) : Response.json({ error: 'No.' }, { status: 401 });
  }) as typeof fetch;

  const add = async (url: string, name: string) => {
    const copies: Copies = { todos: new Map(), events: new Map() };

    const wrote = (): unknown => service.trade();

    const service: Node['service'] = createLinkService({
      ...quietLinkParts,
      row: createMemorySecretRows()('link'),
      fields: {},
      own: async () => ({ name }),
      setInstances: async () => {},
      records: {
        todos: memoryStore(copies.todos, wrote),
        events: memoryStore(copies.events, wrote),
      },
      fetch: fetcher,
      now: () => (clock += 1),
    });

    const node: Node = { url, online: true, lines: new Set(), copies, service };

    cleanups.push(service.close);
    await service.start();
    nodes.set(url, node);

    return node;
  };

  return {
    add,
    replies,
    calls: (path?: string) => (path ? calls.filter((each) => each === path) : calls).length,
  };
};

const towerUrl = 'https://visor-tower.example.com';
const macbookUrl = 'https://pi-macbook.example.com';
const imacUrl = 'https://pi-imac.example.com';

const linkedTrio = async ({ older = false } = {}) => {
  const net = group();
  const tower = await net.add(towerUrl, 'Tower');

  tower.older = older;

  const macbook = await net.add(macbookUrl, 'MacBook');
  const imac = await net.add(imacUrl, 'iMac');

  for (const node of [macbook, imac]) {
    const { code } = await tower.service.invite({ origin: towerUrl });

    await node.service.join({ code, origin: node.url });
  }

  return { tower, macbook, imac, replies: net.replies, calls: net.calls };
};

const todo = (id: string, at: number, title: string): SyncRecord => ({
  id,
  at,
  value: { id, title },
});

const titles = (node: Node, kind: RecordKind = 'todos') =>
  Object.fromEntries(
    [...node.copies[kind].values()].map((record) => [
      record.id,
      record.deleted ? 'deleted' : (record.value as { title: string }).title,
    ]),
  );

const settle = async (...nodes: Node[]) => {
  for (let pass = 0; pass < 3; pass += 1) for (const node of nodes) await node.service.trade();
};

const pushes = async () => {
  for (let turn = 0; turn < 3000; turn += 1) await Promise.resolve();
};

const pass = async (ms: number) => {
  for (let at = 0; at < ms; at += HEARTBEAT_MS) {
    vi.advanceTimersByTime(HEARTBEAT_MS);
    await pushes();
  }
};

const sleep = (node: Node) => {
  node.asleep = true;

  for (const close of node.lines) close();
};

const edit = (node: Node, record: SyncRecord) => {
  node.copies.todos.set(record.id, record);
  void node.service.trade();
};

test('todos and calendars stay on their own instance until the group turns sync on', async () => {
  const { tower, macbook, imac } = await linkedTrio();

  macbook.copies.todos.set('todo-macbook', todo('todo-macbook', 1, 'Water the plants'));
  await settle(macbook, imac);

  expect(tower.service.view()).toMatchObject({
    sync: { todos: false, calendar: false },
  });
  expect(titles(tower)).toEqual({});
  expect(titles(imac)).toEqual({});
});

test('turning todo sync on combines every member’s list, and leaves the calendar alone', async () => {
  const { tower, macbook, imac } = await linkedTrio();

  tower.copies.todos.set('todo-tower', todo('todo-tower', 1, 'Renew the domain'));
  macbook.copies.todos.set('todo-macbook', todo('todo-macbook', 1, 'Water the plants'));
  imac.copies.todos.set('todo-imac', todo('todo-imac', 1, 'Water the plants'));
  imac.copies.events.set('event-imac', todo('event-imac', 1, 'Dentist'));

  expect(await macbook.service.setSync({ todos: true })).toMatchObject({
    sync: { todos: true, calendar: false },
  });
  await settle(macbook, imac);

  const all = {
    'todo-tower': 'Renew the domain',
    'todo-macbook': 'Water the plants',
    'todo-imac': 'Water the plants',
  };

  for (const node of [tower, macbook, imac]) expect(titles(node)).toEqual(all);

  expect(titles(tower, 'events')).toEqual({});
  expect(tower.service.view()).toMatchObject({ sync: { todos: true, calendar: false } });
});

test('the newest edit wins everywhere, and a deletion stays deleted against a stale copy', async () => {
  const { tower, macbook, imac } = await linkedTrio();

  await tower.service.setSync({ calendar: true });
  macbook.copies.events.set('event-a', todo('event-a', 1, 'Standup'));
  await settle(macbook, imac);
  expect(titles(imac, 'events')).toEqual({ 'event-a': 'Standup' });

  imac.copies.events.set('event-a', todo('event-a', 5, 'Standup, moved'));
  macbook.copies.events.set('event-a', todo('event-a', 3, 'Standup, renamed'));
  await settle(imac, macbook);

  for (const node of [tower, macbook, imac]) {
    expect(titles(node, 'events')).toEqual({ 'event-a': 'Standup, moved' });
  }

  imac.online = false;
  macbook.copies.events.set('event-a', { id: 'event-a', at: 9, deleted: true });
  imac.copies.events.set('event-a', todo('event-a', 7, 'Edited offline'));
  await settle(macbook);
  imac.online = true;
  await settle(imac, macbook);

  for (const node of [tower, macbook, imac]) {
    expect(titles(node, 'events')).toEqual({ 'event-a': 'deleted' });
  }
});

test('an instance that was offline settles its own changes and catches up when it returns', async () => {
  const { tower, macbook, imac } = await linkedTrio();

  await tower.service.setSync({ todos: true });
  imac.online = false;
  imac.copies.todos.set('todo-offline', todo('todo-offline', 2, 'Made offline'));
  macbook.copies.todos.set('todo-meanwhile', todo('todo-meanwhile', 3, 'Made meanwhile'));
  await settle(macbook);
  imac.online = true;
  await settle(imac, macbook);

  const all = { 'todo-offline': 'Made offline', 'todo-meanwhile': 'Made meanwhile' };

  for (const node of [tower, macbook, imac]) expect(titles(node)).toEqual(all);
});

test('an edit reaches every other instance with no timer firing', async () => {
  vi.useFakeTimers();

  const { tower, macbook, imac } = await linkedTrio();

  await tower.service.setSync({ todos: true });
  await pushes();
  edit(macbook, todo('todo-a', 1, 'Water the plants'));
  await pushes();
  expect(titles(tower)).toEqual({ 'todo-a': 'Water the plants' });
  expect(titles(imac)).toEqual({ 'todo-a': 'Water the plants' });

  edit(tower, todo('todo-a', 2, 'Water the garden'));
  await pushes();
  expect(titles(macbook)).toEqual({ 'todo-a': 'Water the garden' });
  expect(titles(imac)).toEqual({ 'todo-a': 'Water the garden' });
});

test('an edit made while the leader was off reaches the group as soon as the leader calls', async () => {
  vi.useFakeTimers();

  const { tower, macbook, imac } = await linkedTrio();

  await tower.service.setSync({ todos: true });
  await pushes();
  tower.online = false;
  edit(macbook, todo('todo-a', 1, 'Made while Tower was off'));
  await pushes();
  expect(titles(imac)).toEqual({});

  tower.online = true;
  await tower.service.linkedNow();
  await pushes();
  expect(titles(tower)).toEqual({ 'todo-a': 'Made while Tower was off' });
  expect(titles(imac)).toEqual({ 'todo-a': 'Made while Tower was off' });
});

test('an edit made while a follower slept reaches it once it answers again', async () => {
  vi.useFakeTimers();

  const { tower, macbook, imac } = await linkedTrio();

  await tower.service.setSync({ todos: true });
  await pushes();
  sleep(imac);

  for (const close of tower.lines) close();

  await pushes();
  edit(macbook, todo('todo-a', 1, 'Made while iMac slept'));
  await pushes();
  imac.asleep = false;
  expect(titles(imac)).toEqual({});

  await pass(35_000);
  expect(titles(imac)).toEqual({ 'todo-a': 'Made while iMac slept' });
});

test('a follower the leader can’t call hears of each edit at once, with nobody reading there', async () => {
  vi.useFakeTimers();

  const { tower, macbook, imac, calls } = await linkedTrio();

  await tower.service.setSync({ todos: true });
  await pushes();
  imac.online = false;

  edit(tower, todo('todo-a', 1, 'Water the plants'));
  await pushes();
  expect(titles(imac)).toEqual({ 'todo-a': 'Water the plants' });

  edit(macbook, todo('todo-a', 2, 'Water the garden'));
  await pushes();
  expect(titles(imac)).toEqual({ 'todo-a': 'Water the garden' });

  const before = calls();

  await pass(5 * 60_000);
  expect(calls()).toBe(before);
});

test('a word that lands while the trade before it is finishing is still acted on', async () => {
  vi.useFakeTimers();

  const { tower, imac, replies } = await linkedTrio();
  const finishing = Promise.withResolvers<void>();
  let held = false;

  await tower.service.setSync({ todos: true });
  await pushes();
  imac.online = false;
  replies.rewrite = (reply) => {
    if (!imac.copies.todos.has('todo-a')) return reply;

    held = true;

    return finishing.promise.then(() => reply);
  };
  edit(tower, todo('todo-a', 1, 'Water the plants'));
  await pushes();
  expect(held).toBe(true);

  edit(tower, todo('todo-b', 1, 'Call the dentist'));
  await pushes();
  finishing.resolve();
  await pushes();
  expect(titles(imac)).toEqual({ 'todo-a': 'Water the plants', 'todo-b': 'Call the dentist' });
});

test('a sync that gets through to a leader that was away opens the line again at once', async () => {
  vi.useFakeTimers();

  const { tower, imac } = await linkedTrio();

  await tower.service.setSync({ todos: true });
  await pushes();
  imac.online = false;
  sleep(tower);
  await pushes();
  tower.asleep = false;
  edit(imac, todo('todo-a', 1, 'Made on iMac'));
  await pushes();
  expect(titles(tower)).toEqual({ 'todo-a': 'Made on iMac' });

  edit(tower, todo('todo-b', 1, 'Made on Tower'));
  await pushes();
  expect(titles(imac)).toEqual({ 'todo-a': 'Made on iMac', 'todo-b': 'Made on Tower' });
});

test('a line that went quiet without closing is opened again, and what changed meanwhile arrives', async () => {
  vi.useFakeTimers();

  const { tower, imac, calls } = await linkedTrio();

  await tower.service.setSync({ todos: true });
  await pushes();
  imac.online = false;

  const opened = calls(LINK_LINE_PATH);

  imac.copies.todos.clear();
  tower.copies.todos.set('todo-a', todo('todo-a', 1, 'Changed unheard'));
  vi.advanceTimersByTime(SSE_STALE_MS);
  await pushes();
  expect(titles(imac)).toEqual({ 'todo-a': 'Changed unheard' });

  edit(tower, todo('todo-a', 2, 'Changed before it opened again'));
  await pushes();
  expect(calls(LINK_LINE_PATH)).toBe(opened);

  vi.useRealTimers();
  await eventually(() => titles(imac)['todo-a'] === 'Changed before it opened again');
});

test('only a current member keeps a line, one each, and only while this instance leads', async () => {
  const { tower, macbook, imac } = await linkedTrio();

  await eventually(() => tower.lines.size === 2);
  await tower.service.remove({ url: macbookUrl });
  expect(tower.lines.size).toBe(1);

  imac.online = false;
  await macbook.service.trade();

  const { code } = await tower.service.invite({ origin: towerUrl });

  await macbook.service.join({ code, origin: macbookUrl });
  await tower.service.setMaster({ url: macbookUrl });
  await eventually(() => macbook.lines.size === 2);
  expect(tower.lines.size).toBe(0);
  expect(imac.service.view()).toMatchObject({ master: macbookUrl });

  macbook.service.close();
  expect(macbook.lines.size).toBe(0);
});

test('a removed member that never heard so still loses its line', async () => {
  const { tower, macbook } = await linkedTrio();

  await eventually(() => tower.lines.size === 2);
  macbook.asleep = true;
  await tower.service.remove({ url: macbookUrl });
  expect(tower.lines.size).toBe(1);
  expect(macbook.service.view()).toMatchObject({ linked: true });
});

test('a leader on an older Visor is asked for a line once, not over and over', async () => {
  vi.useFakeTimers();

  const { calls } = await linkedTrio({ older: true });

  await pass(5 * 60_000);
  expect(calls(LINK_LINE_PATH)).toBe(2);
});

test('one edit settles in a few requests, and nothing is sent after that', async () => {
  vi.useFakeTimers();

  const { tower, macbook, imac, calls } = await linkedTrio();

  await tower.service.setSync({ todos: true });
  await pushes();

  const before = calls();

  edit(macbook, todo('todo-a', 1, 'Water the plants'));
  await pushes();
  expect(titles(imac)).toEqual({ 'todo-a': 'Water the plants' });

  const spent = calls() - before;

  expect(spent).toBeLessThanOrEqual(20);

  await pass(5 * 60_000);

  expect(calls() - before).toBe(spent);
});

test('edits made everywhere at once settle too, with every instance trading at the same time', async () => {
  vi.useFakeTimers();

  const { tower, macbook, imac, calls } = await linkedTrio();

  await pushes();

  const before = calls();

  void tower.service.setSync({ todos: true });
  void macbook.service.setSync({ todos: true });
  edit(tower, todo('todo-tower', 1, 'Renew the domain'));
  edit(macbook, todo('todo-macbook', 1, 'Water the plants'));
  edit(imac, todo('todo-imac', 1, 'Call the dentist'));
  await pushes();
  await pushes();

  const all = {
    'todo-tower': 'Renew the domain',
    'todo-macbook': 'Water the plants',
    'todo-imac': 'Call the dentist',
  };

  for (const node of [tower, macbook, imac]) expect(titles(node)).toEqual(all);

  const spent = calls() - before;

  expect(spent).toBeLessThanOrEqual(60);
  await pass(60_000);
  expect(calls() - before).toBe(spent);
});

test('instances that agree trade nothing more, however far ahead a record is stamped', async () => {
  const { tower, macbook, imac, calls } = await linkedTrio();

  await tower.service.setSync({ todos: true });
  edit(macbook, todo('todo-ahead', 8.64e15, 'Pinned'));
  await settle(tower, macbook, imac);

  const traded = calls();

  await settle(tower, macbook, imac);
  expect(calls()).toBe(traded);
});

test('two that can never agree on a record slow down instead of trading without end', async () => {
  const { tower, macbook, calls, replies } = await linkedTrio();
  let title = 0;

  await tower.service.setSync({ todos: true });
  await settle(macbook, tower);
  vi.useFakeTimers();
  replies.rewrite = (reply) => {
    title += 1;

    return reply && typeof reply === 'object'
      ? {
          ...reply,
          kinds: { todos: { records: [todo('todo-a', title, `Title ${title}`)], want: [] } },
        }
      : reply;
  };

  const records = await captureLogs();

  edit(macbook, todo('todo-b', 1, 'Water the plants'));

  for (let turn = 0; turn < 20; turn += 1) await pushes();

  const traded = calls();

  await pushes();
  expect(calls()).toBe(traded);
  expect(records.map(({ level, properties }) => [level, properties.peer])).toEqual([
    ['warning', towerUrl],
  ]);
});

test('with no line, a follower the leader can’t call takes its edits once it asks what the leader has on', async () => {
  vi.useFakeTimers();

  const { tower, imac, calls } = await linkedTrio({ older: true });

  await tower.service.setSync({ todos: true });
  await pushes();
  imac.online = false;
  edit(tower, todo('todo-a', 1, 'Water the plants'));
  await pushes();
  expect(titles(imac)).toEqual({});

  await imac.service.askLeader();
  await pushes();
  expect(titles(imac)).toEqual({ 'todo-a': 'Water the plants' });

  edit(tower, todo('todo-a', 2, 'Water the garden'));
  await pushes();
  await imac.service.askLeader();
  await pushes();
  expect(titles(imac)).toEqual({ 'todo-a': 'Water the garden' });

  const before = calls(LINK_SYNC_PATH);

  await imac.service.askLeader();
  await pushes();
  expect(calls(LINK_SYNC_PATH)).toBe(before);
});

test('finding the leader away costs one call and holds reminders, with no trade tried', async () => {
  vi.useFakeTimers();

  const { tower, macbook, calls } = await linkedTrio();

  await tower.service.setSync({ todos: true });
  await pushes();
  tower.online = false;

  const before = calls();

  await macbook.service.askLeader();
  await pushes();
  expect(macbook.service.heldReminders()).toEqual({ todos: true, events: false, away: true });
  expect(calls() - before).toBe(1);
});

test('only the leader fires synced reminders, held here while it’s away, until a new leader takes them', async () => {
  const { tower, macbook, imac } = await linkedTrio();
  const none = { todos: false, events: false, away: false };

  for (const node of [tower, macbook, imac]) expect(node.service.heldReminders()).toEqual(none);

  await tower.service.setSync({ todos: true });
  await settle(macbook, imac);

  expect(tower.service.heldReminders()).toEqual(none);
  expect(macbook.service.heldReminders()).toEqual({ todos: true, events: false, away: false });

  tower.online = false;
  await macbook.service.askLeader();
  expect(macbook.service.heldReminders()).toEqual({ todos: true, events: false, away: true });

  await expect(macbook.service.setMaster({ url: macbookUrl })).rejects.toThrow('isn’t answering');
  tower.online = true;
  await macbook.service.setMaster({ url: macbookUrl });
  expect(macbook.service.heldReminders()).toEqual(none);
});

test('a leader that is switched off is logged once, and once more when it is back', async () => {
  const { tower, macbook, imac } = await linkedTrio();

  await tower.service.setSync({ todos: true });
  await settle(macbook);

  const records = await captureLogs();
  const levels = () => records.map((record) => record.level);

  let edits = 0;

  const change = async () => {
    edits += 1;
    macbook.copies.todos.set('todo-a', todo('todo-a', edits, `Edit ${edits}`));
    await macbook.service.trade();
  };

  tower.online = false;

  for (let round = 0; round < 3; round += 1) await change();

  expect(levels()).toEqual(['warning']);
  expect(records[0]?.properties.reason).toBe("visor-tower.example.com isn't answering.");

  tower.online = true;

  for (let round = 0; round < 3; round += 1) await change();

  expect(levels()).toEqual(['warning', 'info']);

  await settle(tower, macbook, imac);
  tower.online = false;
  await change();

  expect(levels()).toEqual(['warning', 'info', 'warning']);
});

test('records the other side refuses are skipped, so they never hold up the rest', async () => {
  const { tower, macbook } = await linkedTrio();

  await tower.service.setSync({ todos: true });

  for (let index = 0; index < 120; index += 1) {
    macbook.copies.todos.set(
      `unreadable-macbook-${index}`,
      todo(`unreadable-macbook-${index}`, 1, 'Unread'),
    );
    tower.copies.todos.set(
      `unreadable-tower-${index}`,
      todo(`unreadable-tower-${index}`, 1, 'Unread'),
    );
  }

  macbook.copies.todos.set('todo-macbook', todo('todo-macbook', 1, 'Water the plants'));
  tower.copies.todos.set('todo-tower', todo('todo-tower', 1, 'Renew the domain'));

  await macbook.service.trade();

  expect(titles(tower)['todo-macbook']).toBe('Water the plants');
  expect(titles(macbook)['todo-tower']).toBe('Renew the domain');
});

test('large records travel a few at a time, each message within its size', async () => {
  const { tower, macbook } = await linkedTrio();

  await tower.service.setSync({ todos: true });

  for (let index = 0; index < 12; index += 1) {
    tower.copies.todos.set(`todo-${index}`, todo(`todo-${index}`, 1, 'x'.repeat(1024 * 1024)));
  }

  await settle(tower, macbook);

  expect(macbook.copies.todos.size).toBe(12);
});

test('records from a newer link version are refused with a reason', async () => {
  const { tower } = await linkedTrio();

  await tower.service.setSync({ todos: true });

  await expect(
    tower.service.records({ version: LINK_VERSION + 1, offer: { todos: {} } }),
  ).rejects.toThrow('newer');
  expect(await tower.service.records({ version: LINK_VERSION, offer: { todos: {} } })).toEqual({
    version: LINK_VERSION,
    kinds: { todos: { records: [], want: [], refused: [] } },
  });
});

test('a follower takes nothing from a leader on a newer link version, and gives it nothing', async () => {
  const { tower, macbook, replies } = await linkedTrio();

  await tower.service.setSync({ todos: true });
  tower.copies.todos.set('todo-tower', todo('todo-tower', 1, 'Renew the domain'));
  macbook.copies.todos.set('todo-macbook', todo('todo-macbook', 1, 'Water the plants'));
  replies.rewrite = (reply) =>
    reply && typeof reply === 'object' ? { ...reply, version: LINK_VERSION + 1 } : reply;

  await settle(macbook);

  expect(titles(macbook)).toEqual({ 'todo-macbook': 'Water the plants' });
  expect(titles(tower)).toEqual({ 'todo-tower': 'Renew the domain' });
});

test('a record stamped far ahead is kept as of now, here and on the instance it goes on to', async () => {
  const { tower, macbook, imac } = await linkedTrio();

  await tower.service.setSync({ todos: true });
  macbook.copies.todos.set('todo-ahead', todo('todo-ahead', 8.64e15, 'Pinned'));
  await settle(macbook, imac);

  // The clock these instances share counts up from a second past the epoch.
  for (const node of [tower, imac]) {
    expect(node.copies.todos.get('todo-ahead')?.at).toBeLessThan(10 * 60_000);
  }
});
