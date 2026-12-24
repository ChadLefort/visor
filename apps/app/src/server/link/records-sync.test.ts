import { afterEach, expect, test } from 'bun:test';

import { configure, getConfig } from '@logtape/logtape';
import type { LogRecord } from '@logtape/logtape';
import {
  LINK_ACCEPT_PATH,
  LINK_MEMBERSHIP_PATH,
  LINK_RECORDS_PATH,
  LINK_SYNC_PATH,
  LINK_VERSION,
} from '@visor/shared/link/link';

import { createMemorySecretRows } from '~/server/database/secret-rows';
import { fakeInterval } from '~/server/interval.fixture';

import type { LinkCaller } from './group-document';
import { quietLinkParts, receivedCall } from './link-state.fixture';
import type { RecordKind, RecordStore, SyncRecord } from './record-store';
import { isNewerRecord, parseRecordsRequest } from './records';
import { createLinkService, parseChange } from './service';
import { parseExchange } from './trade';

const cleanups: (() => unknown)[] = [];

afterEach(async () => {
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

const memoryStore = (copies: Map<string, SyncRecord>): RecordStore => ({
  read: async () => [...copies.values()],
  write: async (records) => {
    const refused: string[] = [];

    for (const record of records) {
      if (!isNewerRecord(record, copies.get(record.id))) continue;

      if (record.id.startsWith('unreadable-')) refused.push(record.id);
      else copies.set(record.id, record);
    }

    return refused;
  },
});

type Node = {
  url: string;
  online: boolean;
  copies: Copies;
  service: ReturnType<typeof fakeInterval<ReturnType<typeof createLinkService>>>;
};

const group = () => {
  const nodes = new Map<string, Node>();
  const replies = { rewrite: (reply: unknown) => reply };
  let clock = 1000;

  const fetcher = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(
      typeof input === 'string' ? input : input instanceof URL ? input.href : input.url,
    );

    const node = nodes.get(url.origin);

    if (!node?.online) throw new TypeError('fetch failed');

    if (url.pathname === LINK_ACCEPT_PATH) {
      return Response.json(
        await node.service.accept(JSON.parse(typeof init?.body === 'string' ? init.body : '')),
      );
    }

    const { caller, body } = receivedCall(node.service, input, init);

    const routes: Record<string, (from: LinkCaller) => Promise<unknown>> = {
      [LINK_SYNC_PATH]: (from) => node.service.receive(from, parseExchange(body)),
      [LINK_MEMBERSHIP_PATH]: (from) => node.service.change(from, parseChange(body)),
      [LINK_RECORDS_PATH]: () => node.service.records(parseRecordsRequest(body)),
    };

    const answered = caller ? await routes[url.pathname]?.(caller) : undefined;
    const reply = url.pathname === LINK_RECORDS_PATH ? replies.rewrite(answered) : answered;

    return reply ? Response.json(reply) : Response.json({ error: 'No.' }, { status: 401 });
  }) as typeof fetch;

  const add = async (url: string, name: string) => {
    const copies: Copies = { todos: new Map(), events: new Map() };

    const service = fakeInterval(
      createLinkService({
        ...quietLinkParts,
        row: createMemorySecretRows()('link'),
        fields: {},
        own: async () => ({ name }),
        setInstances: async () => {},
        records: { todos: memoryStore(copies.todos), events: memoryStore(copies.events) },
        fetch: fetcher,
        now: () => (clock += 1),
      }),
    );

    const node = { url, online: true, copies, service };

    cleanups.push(service.close);
    await service.start();
    nodes.set(url, node);

    return node;
  };

  return { add, replies };
};

const towerUrl = 'https://visor-tower.example.com';
const macbookUrl = 'https://pi-macbook.example.com';
const imacUrl = 'https://pi-imac.example.com';

const linkedTrio = async () => {
  const net = group();
  const tower = await net.add(towerUrl, 'Tower');
  const macbook = await net.add(macbookUrl, 'MacBook');
  const imac = await net.add(imacUrl, 'iMac');

  for (const node of [macbook, imac]) {
    const { code } = await tower.service.invite({ origin: towerUrl });

    await node.service.join({ code, origin: node.url });
  }

  return { tower, macbook, imac, replies: net.replies };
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
  for (let pass = 0; pass < 2; pass += 1) for (const node of nodes) await node.service.fire();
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

test('only the leader fires synced reminders, held here while it’s away, until a new leader takes them', async () => {
  const { tower, macbook, imac } = await linkedTrio();
  const none = { todos: false, events: false, away: false };

  for (const node of [tower, macbook, imac]) expect(node.service.heldReminders()).toEqual(none);

  await tower.service.setSync({ todos: true });
  await settle(macbook, imac);

  expect(tower.service.heldReminders()).toEqual(none);
  expect(macbook.service.heldReminders()).toEqual({ todos: true, events: false, away: false });

  tower.online = false;
  await macbook.service.fire();
  expect(macbook.service.heldReminders()).toEqual({ todos: true, events: false, away: true });

  await expect(macbook.service.setMaster({ url: macbookUrl })).rejects.toThrow('isn’t answering');
  tower.online = true;
  await macbook.service.setMaster({ url: macbookUrl });
  expect(macbook.service.heldReminders()).toEqual(none);
});

test('a leader that is switched off is logged once, and once more when it is back', async () => {
  const { tower, macbook } = await linkedTrio();

  await tower.service.setSync({ todos: true });
  await settle(macbook);

  const records = await captureLogs();
  const levels = () => records.map((record) => record.level);

  tower.online = false;

  for (let round = 0; round < 3; round += 1) await macbook.service.fire();

  expect(levels()).toEqual(['warning']);
  expect(records[0]?.properties.reason).toBe("visor-tower.example.com isn't answering.");

  tower.online = true;

  for (let round = 0; round < 3; round += 1) await macbook.service.fire();

  expect(levels()).toEqual(['warning', 'info']);

  tower.online = false;
  await macbook.service.fire();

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

  for (let round = 0; round < 3; round += 1) await macbook.service.fire();

  expect(titles(tower)['todo-macbook']).toBe('Water the plants');
  expect(titles(macbook)['todo-tower']).toBe('Renew the domain');
});

test('large records travel a few at a time, each message within its size', async () => {
  const { tower, macbook } = await linkedTrio();

  await tower.service.setSync({ todos: true });

  for (let index = 0; index < 12; index += 1) {
    tower.copies.todos.set(`todo-${index}`, todo(`todo-${index}`, 1, 'x'.repeat(1024 * 1024)));
  }

  for (let round = 0; round < 12 && macbook.copies.todos.size < 12; round += 1) {
    await macbook.service.fire();
  }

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
