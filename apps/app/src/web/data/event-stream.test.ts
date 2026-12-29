import { afterEach, expect, setSystemTime, spyOn, test, vi } from 'bun:test';

import { QueryClient } from '@tanstack/react-query';
import { splitChanges } from '@visor/shared/streams/snapshot-patch';
import type { HeldValue } from '@visor/shared/streams/snapshot-patch';
import * as z from 'zod/mini';

import { openEventStream, refetchUnlessStreamed } from '~/web/data/event-stream';

const present = z.unknown().check(z.refine(Boolean));

class FakeSource extends EventTarget {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSED = 2;
  static opened: FakeSource[] = [];
  readyState = 0;

  constructor(readonly url: string) {
    super();
    FakeSource.opened.push(this);
  }

  close() {
    this.readyState = FakeSource.CLOSED;
  }

  fail(closed: boolean) {
    this.readyState = closed ? FakeSource.CLOSED : FakeSource.CONNECTING;

    this.dispatchEvent(new Event('error'));
  }
}

const globals = globalThis as Record<string, unknown>;

const saved = {
  EventSource: globals.EventSource,
  window: globals.window,
  document: globals.document,
};

afterEach(() => {
  vi.useRealTimers();
  Object.assign(globals, saved);
  FakeSource.opened = [];
});

test('a stream the browser gave up on opens again, and right away once the app is back', () => {
  vi.useFakeTimers();

  const page = new EventTarget();
  const document = Object.assign(new EventTarget(), { visibilityState: 'visible' });

  Object.assign(globals, { EventSource: FakeSource, window: page, document });

  const close = openEventStream({
    path: '/api/events',
    event: 'dashboard',
    key: ['dashboard'],
    schema: present,
    client: new QueryClient(),
    setState: () => {},
  });

  FakeSource.opened[0]?.fail(false);
  expect(FakeSource.opened).toHaveLength(1);

  FakeSource.opened[0]?.fail(true);
  vi.advanceTimersByTime(999);
  expect(FakeSource.opened).toHaveLength(1);
  vi.advanceTimersByTime(1);
  expect(FakeSource.opened).toHaveLength(2);

  FakeSource.opened[1]?.fail(true);
  page.dispatchEvent(new Event('online'));
  expect(FakeSource.opened).toHaveLength(3);

  close();
  FakeSource.opened[2]?.fail(true);
  vi.advanceTimersByTime(1000);
  expect(FakeSource.opened).toHaveLength(3);
});

test('a stream that looks open but has heard nothing for a while opens again', () => {
  const document = Object.assign(new EventTarget(), { visibilityState: 'visible' });
  const statuses: string[] = [];

  Object.assign(globals, { EventSource: FakeSource, window: new EventTarget(), document });

  const close = openEventStream({
    path: '/api/events',
    event: 'dashboard',
    key: ['dashboard'],
    schema: present,
    client: new QueryClient(),
    setState: ({ status }) => statuses.push(status),
  });

  const first = FakeSource.opened[0];

  if (!first) throw new Error('Missing the stream.');

  first.readyState = FakeSource.OPEN;
  first.dispatchEvent(new Event('open'));

  try {
    setSystemTime(new Date(Date.now() + 10_000));
    first.dispatchEvent(new Event('ping'));
    setSystemTime(new Date(Date.now() + 10_000));
    document.dispatchEvent(new Event('visibilitychange'));
    expect(FakeSource.opened).toHaveLength(1);

    setSystemTime(new Date(Date.now() + 6000));
    document.dispatchEvent(new Event('visibilitychange'));
    expect(FakeSource.opened).toHaveLength(2);
    expect(statuses.at(-1)).toBe('reconnecting');
  } finally {
    setSystemTime();
    close();
  }
});

const conversationStream = (schema: z.core.$ZodObject = z.looseObject({})) => {
  Object.assign(globals, {
    EventSource: FakeSource,
    window: new EventTarget(),
    document: Object.assign(new EventTarget(), { visibilityState: 'visible' }),
  });

  const client = new QueryClient();
  const key = ['snapshot', 'PROJ-1'];

  client.getQueryCache().build(client, { queryKey: key, queryFn: async () => null });

  const close = openEventStream({
    path: '/api/tickets/PROJ-1/events',
    event: 'snapshot',
    split: 'messages',
    key,
    schema,
    client,
    setState: () => {},
  });

  let revision = -1;
  let source = FakeSource.opened.at(-1);

  source?.addEventListener('open', () => {
    revision = -1;
  });

  const deliver = async (name: string, value: unknown) => {
    FakeSource.opened
      .at(-1)
      ?.dispatchEvent(new MessageEvent(name, { data: JSON.stringify(value) }));
    // oxlint-disable-next-line visor/test-sleeps -- the stream stores a value once its own cancelQueries settles, and a resync stores nothing, so no event marks either
    await Bun.sleep(0);
  };

  const send = async (name: string, value: unknown) => {
    if (FakeSource.opened.at(-1) !== source) {
      source = FakeSource.opened.at(-1);
      revision = -1;
    }

    if (name === 'snapshot') value = { revision: ++revision, value };

    if (name === 'patch') value = { revision: ++revision, ...(value as object) };

    await deliver(name, value);
  };

  return { client, key, send, deliver, close };
};

const windowUpdates = () => {
  const values = [
    { messages: ['old', 'older'], partial: 'Hel' },
    { messages: ['kept', 'new user'], partial: 'Hel' },
    { messages: ['kept', 'new user'], partial: 'Hello' },
    { messages: ['kept', 'new user', 'reply'], partial: '' },
  ];

  let held: HeldValue | undefined;

  const updates = values.map((value) => {
    const update = splitChanges(held, value, 'messages', value.messages);

    held = update.held;

    return update;
  });

  return { values, updates };
};

test('a missed window replacement resyncs before tails or settlement corrupt the transcript', async () => {
  const { client, key, deliver, close } = conversationStream();
  const { values, updates } = windowUpdates();

  const receive = (index: number) => {
    const update = updates[index];

    return deliver(update.event ?? 'snapshot', JSON.parse(update.data!));
  };

  try {
    await receive(0);
    await receive(2);
    expect(FakeSource.opened).toHaveLength(2);
    expect(client.getQueryData(key)).toEqual(values[0]);
    await receive(3);
    expect(client.getQueryData(key)).toEqual(values[0]);

    const recovered = splitChanges(undefined, values[3], 'messages', values[3].messages);

    await deliver('snapshot', JSON.parse(recovered.data!));
    expect(client.getQueryData(key)).toEqual(values[3]);
  } finally {
    close();
  }
});

for (const order of [
  [0, 1, 2, 1],
  [0, 2, 1],
]) {
  test(`replacement snapshots arriving as ${order.join(',')} resync before changing the window`, async () => {
    const { client, key, deliver, close } = conversationStream();
    const { values, updates } = windowUpdates();
    const later = { messages: ['next user', 'last user'], partial: 'Hello' };

    const replacements = [
      updates[0],
      updates[1],
      splitChanges(updates[1].held, later, 'messages', later.messages),
    ];

    try {
      for (const index of order) {
        const update = replacements[index];

        await deliver('snapshot', JSON.parse(update.data!));
      }

      expect(FakeSource.opened).toHaveLength(order.length === 4 ? 2 : 3);
      expect(client.getQueryData(key)).toEqual(order.length === 4 ? later : values[0]);
    } finally {
      close();
    }
  });
}

test('a reconnect across a window shift resets the sequence before tails and settlement', async () => {
  const { client, key, deliver, close } = conversationStream();
  const { values, updates } = windowUpdates();

  try {
    await deliver('snapshot', JSON.parse(updates[0].data!));
    FakeSource.opened[0]?.dispatchEvent(new Event('open'));

    let held: HeldValue | undefined;

    for (const value of values.slice(1)) {
      const update = splitChanges(held, value, 'messages', value.messages);

      held = update.held;
      await deliver(update.event ?? 'snapshot', JSON.parse(update.data!));
      expect(client.getQueryData(key)).toEqual(value);
    }

    expect(FakeSource.opened).toHaveLength(1);
  } finally {
    close();
  }
});

test('patches append messages and replace or remove the other keys of the last snapshot', async () => {
  const { client, key, send, close } = conversationStream();

  await send('snapshot', { messages: ['one'], partial: 'Hel', error: 'Failed' });
  await send('patch', { set: { partial: 'Hello' } });
  expect(client.getQueryData(key)).toEqual({
    messages: ['one'],
    partial: 'Hello',
    error: 'Failed',
  });

  await send('patch', { append: { from: 1, items: ['two'] }, set: { partial: '' } });
  await send('patch', { append: { from: 1, items: ['two, done', 'three'] }, unset: ['error'] });
  expect(client.getQueryData(key)).toEqual({
    messages: ['one', 'two, done', 'three'],
    partial: '',
  });

  await send('patch', { drop: 2, append: { from: 1, items: ['four'] } });
  expect(client.getQueryData(key)).toEqual({ messages: ['three', 'four'], partial: '' });

  await send('snapshot', { messages: ['three'] });
  await send('patch', { set: { partial: 'Next' } });
  expect(client.getQueryData(key)).toEqual({ messages: ['three'], partial: 'Next' });

  close();
});

test("other writes to the query don't throw off what the stream rebuilds", async () => {
  const { client, key, send, close } = conversationStream();

  await send('snapshot', { messages: ['one'], partial: '' });
  client.setQueryData(key, { messages: ['one', 'optimistic'], partial: '', extra: true });
  await send('patch', { append: { from: 1, items: ['two'] } });
  expect(client.getQueryData(key)).toEqual({ messages: ['one', 'two'], partial: '' });

  close();
});

test('a gap reconnects for a whole snapshot and ignores further patches until it arrives', async () => {
  const { client, key, send, close } = conversationStream();

  await send('snapshot', { messages: ['one'], partial: 'Hello' });
  await send('patch', { text: [['partial', 2, ' gap']] });
  expect(FakeSource.opened).toHaveLength(2);
  expect(FakeSource.opened[0]?.readyState).toBe(FakeSource.CLOSED);
  expect(client.getQueryData(key)).toEqual({ messages: ['one'], partial: 'Hello' });
  await send('patch', { set: { partial: 'Wrong' } });
  expect(client.getQueryData(key)).toEqual({ messages: ['one'], partial: 'Hello' });
  await send('snapshot', { messages: ['one'], partial: 'Hello recovered' });
  await send('patch', { text: [['partial', 15, ' tail']] });
  expect(client.getQueryData(key)).toEqual({ messages: ['one'], partial: 'Hello recovered tail' });
  close();
});

for (const revision of [1, 3]) {
  test(`revision ${revision} after revision 1 resyncs rather than duplicating or losing text`, async () => {
    const { client, key, send, close } = conversationStream();

    await send('snapshot', { messages: [], partial: '' });
    await send('patch', { text: [['partial', 0, 'Hello']] });
    await send('patch', { revision, text: [['partial', 5, ' wrong']] });
    expect(FakeSource.opened).toHaveLength(2);
    expect(client.getQueryData(key)).toEqual({ messages: [], partial: 'Hello' });
    await send('snapshot', { messages: [], partial: 'Hello world' });
    await send('patch', { text: [['partial', 11, '!']] });
    expect(client.getQueryData(key)).toEqual({ messages: [], partial: 'Hello world!' });
    close();
  });
}

test('a reconnect mid-reply starts with a whole snapshot before resuming tails and settlement', async () => {
  const { client, key, send, close } = conversationStream();

  await send('snapshot', { messages: [], partial: 'Hel' });
  await send('patch', { text: [['partial', 3, 'lo']] });
  FakeSource.opened[0]?.dispatchEvent(new Event('open'));
  await send('snapshot', { messages: [], partial: 'Hello wor' });
  await send('patch', { text: [['partial', 9, 'ld']] });
  await send('patch', { append: { from: 0, items: ['Hello world'] }, set: { partial: '' } });
  expect(client.getQueryData(key)).toEqual({ messages: ['Hello world'], partial: '' });
  close();
});

test('a patch is checked against the schema where it changes the value, and resyncs when it fails', async () => {
  const schema = z.object({
    messages: z.array(z.string()),
    partial: z.string(),
    error: z.optional(z.string()),
  });

  const { client, key, send, close } = conversationStream(schema);

  await send('snapshot', { messages: ['one'], partial: '', error: 'Failed' });
  await send('patch', { append: { from: 1, items: ['two'] }, set: { stray: true } });
  expect(client.getQueryData(key)).toEqual({
    messages: ['one', 'two'],
    partial: '',
    error: 'Failed',
  });

  for (const [index, broken] of [
    { append: { from: 2, items: [3] } },
    { set: { partial: 5 } },
    { unset: ['partial'] },
  ].entries()) {
    await send('patch', broken);
    expect(FakeSource.opened).toHaveLength(index + 2);
    expect(client.getQueryData(key)).toEqual({
      messages: ['one', 'two'],
      partial: '',
      error: 'Failed',
    });
    await send('snapshot', { messages: ['one', 'two'], partial: '', error: 'Failed' });
  }

  close();
});

const connectedDashboard = () => {
  const document = Object.assign(new EventTarget(), { visibilityState: 'visible' });

  Object.assign(globals, { EventSource: FakeSource, window: new EventTarget(), document });

  const client = new QueryClient();
  const key = ['dashboard'];
  const invalidate = spyOn(client, 'invalidateQueries');

  const close = openEventStream({
    path: '/',
    event: 'dashboard',
    key,
    schema: present,
    client,
    setState() {},
  });

  const stream = FakeSource.opened[0];

  if (!stream) throw new Error('Missing the stream.');

  stream.readyState = FakeSource.OPEN;
  stream.dispatchEvent(new Event('open'));

  const refetches = () => invalidate.mock.calls.filter(([filters]) => filters?.queryKey === key);

  return { client, key, stream, refetches: () => refetches().length, close };
};

test('only the first drop of a connected stream refetches, leaving retries to polling', () => {
  const { stream, refetches, close } = connectedDashboard();

  stream.fail(false);
  stream.fail(false);
  stream.fail(false);
  expect(refetches()).toBe(1);

  close();
});

test("the server's error event on an open stream opens it again, so it can recover", () => {
  vi.useFakeTimers();

  const { stream, refetches, close } = connectedDashboard();

  stream.dispatchEvent(new MessageEvent('error', { data: '{"error":"Snapshot unavailable"}' }));
  expect(refetches()).toBe(1);
  vi.advanceTimersByTime(1000);
  expect(FakeSource.opened).toHaveLength(2);
  expect(stream.readyState).toBe(FakeSource.CLOSED);

  close();
});

test('a transient reconnect cancels a pending reopen scheduled from an earlier server error', () => {
  vi.useFakeTimers();

  const { stream, close } = connectedDashboard();

  stream.dispatchEvent(new MessageEvent('error', { data: '{"error":"Snapshot unavailable"}' }));
  stream.fail(false);
  stream.readyState = FakeSource.OPEN;
  stream.dispatchEvent(new Event('open'));
  vi.advanceTimersByTime(2000);
  expect(FakeSource.opened).toHaveLength(1);

  close();
});

test('a stream that opens only to fail again keeps backing off', () => {
  vi.useFakeTimers();

  const { stream, close } = connectedDashboard();
  const failing = { data: '{"error":"Snapshot unavailable"}' };

  stream.dispatchEvent(new MessageEvent('error', failing));
  vi.advanceTimersByTime(1000);

  const second = FakeSource.opened[1];

  if (!second) throw new Error('Missing the retry.');

  second.readyState = FakeSource.OPEN;
  second.dispatchEvent(new Event('open'));
  second.dispatchEvent(new MessageEvent('error', failing));
  vi.advanceTimersByTime(1999);
  expect(FakeSource.opened).toHaveLength(2);
  vi.advanceTimersByTime(1);
  expect(FakeSource.opened).toHaveLength(3);

  close();
});

test('a ping shows a quiet stream works, but not while it waits to retry', () => {
  vi.useFakeTimers();

  const { stream, close } = connectedDashboard();
  const failing = { data: '{"error":"Snapshot unavailable"}' };

  const reopened = (index: number) => {
    const next = FakeSource.opened[index];

    if (!next) throw new Error('Missing the retry.');

    next.readyState = FakeSource.OPEN;
    next.dispatchEvent(new Event('open'));

    return next;
  };

  stream.dispatchEvent(new MessageEvent('error', failing));
  stream.dispatchEvent(new Event('ping'));
  vi.advanceTimersByTime(1000);
  reopened(1).dispatchEvent(new MessageEvent('error', failing));
  vi.advanceTimersByTime(1999);
  expect(FakeSource.opened).toHaveLength(2);
  vi.advanceTimersByTime(1);

  const third = reopened(2);

  third.dispatchEvent(new Event('ping'));
  third.fail(true);
  vi.advanceTimersByTime(1000);
  expect(FakeSource.opened).toHaveLength(4);

  close();
});

test('a mutation refetches a view only while no stream pushes it', async () => {
  const { client, key, stream, refetches, close } = connectedDashboard();

  await refetchUnlessStreamed(client, key);
  expect(refetches()).toBe(0);

  stream.fail(true);
  await refetchUnlessStreamed(client, key);
  expect(refetches()).toBe(2);

  close();
});

test('an entries event sets its own query, and each connection starts the family over', async () => {
  const document = Object.assign(new EventTarget(), { visibilityState: 'visible' });

  Object.assign(globals, { EventSource: FakeSource, window: new EventTarget(), document });

  const client = new QueryClient();
  const entry = z.object({ id: z.string(), on: z.boolean() });

  const close = openEventStream({
    path: '/',
    event: 'dashboard',
    key: ['dashboard'],
    schema: present,
    client,
    setState() {},
    entries: { event: 'entry', schema: entry, family: ['entry'], key: ({ id }) => id },
  });

  const stream = FakeSource.opened[0];

  if (!stream) throw new Error('Missing the stream.');

  const send = (value: unknown) =>
    stream.dispatchEvent(new MessageEvent('entry', { data: JSON.stringify(value) }));

  stream.readyState = FakeSource.OPEN;
  stream.dispatchEvent(new Event('open'));
  send({ id: 'a', on: true });
  send({ id: 'b', on: false });
  send({ id: 'c', on: 'yes' });

  expect(client.getQueryData(['entry', 'a'])).toEqual({ id: 'a', on: true });
  expect(client.getQueryData(['entry', 'b'])).toEqual({ id: 'b', on: false });
  expect(client.getQueryData(['entry', 'c'])).toBeUndefined();

  stream.dispatchEvent(new Event('open'));
  await Promise.resolve();
  send({ id: 'b', on: true });

  expect(client.getQueryData(['entry', 'a'])).toBeUndefined();
  expect(client.getQueryData(['entry', 'b'])).toEqual({ id: 'b', on: true });

  close();
});
