import { expect, test } from 'bun:test';
import { createConnection } from 'node:net';

import { createParser } from 'eventsource-parser';

import {
  isMultiplexedStreamPath,
  MAX_MULTIPLEX_CHANNELS,
  MAX_MULTIPLEX_SESSIONS,
  MULTIPLEX_EVENTS,
} from './multiplex';
import { createMultiplexHub, createMultiplexStream } from './multiplex-hub';
import type { MultiplexSink } from './multiplex-hub';

const recordingSink = () => {
  const sent: { event: string; data: string }[] = [];
  const checks = new Set<() => void>();

  const record = (event: string, data: string) => {
    sent.push({ event, data });

    for (const check of checks) check();
  };

  const until = (done: () => boolean) =>
    new Promise<void>((resolve) => {
      const check = () => {
        if (!done()) return;

        checks.delete(check);
        resolve();
      };

      checks.add(check);
      check();
    });

  const sink: MultiplexSink = {
    send: record,
    sendChannel: (_channelId, event, data) => {
      record(event, data);

      return true;
    },
    dropChannel: () => {},
    closed: () => false,
  };

  return { sent, sink, until };
};

const readParsedEvents = async (
  reader: ReadableStreamDefaultReader<Uint8Array>,
  stop: (events: { event: string; data: string }[]) => boolean,
) => {
  const decoder = new TextDecoder();
  const events: { event: string; data: string }[] = [];

  const parser = createParser({
    onEvent: ({ event = 'message', data }) => events.push({ event, data }),
  });

  while (!stop(events)) {
    const read = await reader.read();

    if (read.done) {
      break;
    }

    parser.feed(decoder.decode(read.value, { stream: true }));
  }

  return events;
};

test('allows only known web event stream paths and rejects traversal or non-stream endpoints', () => {
  for (const allowed of [
    '/api/events',
    '/api/events?desktop=1',
    '/api/push/notices',
    '/api/push/notices?desktop=1',
    '/api/needs/events?timeZone=America%2FChicago',
    '/api/code/changes?folder=%2Frepo',
    '/api/code/lsp/events?folder=%2Frepo&language=typescript',
    '/api/tickets/AP-123/events',
    '/api/terminals/home/events',
    '/api/terminals/code-0123456789abcdef/chat/events?limit=20',
    '/api/rex/events',
    '/api/rex/blocks/session%3A01/block%3A02/events?snapshot=gzip',
    '/api/rex/blocks/session%3A01/block%3A02/chat/events?limit=20',
  ]) {
    expect(isMultiplexedStreamPath(allowed)).toBe(true);
  }

  for (const rejected of [
    '/api/streams',
    '/api/code/file?folder=%2Frepo&path=a.ts',
    '/api/settings',
    'https://evil.example/api/events',
    '//evil.example/api/events',
    '/api/tickets/../settings',
    '/api/tickets/a%2Fb/events',
    '/api/tickets/a/b/events',
    '/api/rex/blocks/session%3A01/block%3A02/screen',
    '/api/events#frag',
    '/api/events\r\nX-Injected: 1',
    'api/events',
    '',
  ]) {
    expect(isMultiplexedStreamPath(rejected)).toBe(false);
  }
});

test('multiplex hub isolates owners, forwards channel lifecycle, and aborts closed channels', async () => {
  const hub = createMultiplexHub();
  const { sent, sink, until } = recordingSink();
  const stream = new TransformStream<string, string>();
  const writer = stream.writable.getWriter();
  let aborted = false;

  const session = hub.openSession('owner-a', sink);

  expect(session).toBeDefined();

  const id = session!.id;

  expect(
    hub.openChannels({
      id,
      owner: 'owner-b',
      channels: [{ id: '1', path: '/api/events' }],
      baseUrl: 'http://127.0.0.1:3141',
      headers: new Headers(),
      dispatch: async () => new Response(),
    }),
  ).toBeUndefined();

  expect(
    hub.openChannels({
      id,
      owner: 'owner-a',
      channels: [{ id: '1', path: '/api/settings' }],
      baseUrl: 'http://127.0.0.1:3141',
      headers: new Headers(),
      dispatch: async () => new Response(),
    }),
  ).toEqual([{ id: '1', reason: 'invalid' }]);

  expect(
    hub.openChannels({
      id,
      owner: 'owner-a',
      channels: [
        { id: 'bad', path: '/api/settings' },
        { id: '1', path: '/api/events' },
      ],
      baseUrl: 'http://127.0.0.1:3141',
      headers: new Headers({ 'content-type': 'application/json', 'x-visor-loopback': 'forged' }),
      dispatch: async (request) => {
        expect(new URL(request.url).pathname).toBe('/api/events');
        expect(request.headers.get('accept')).toBe('text/event-stream');
        expect(request.headers.get('content-type')).toBeNull();
        expect(request.headers.get('x-visor-loopback')).toBeNull();
        request.signal.addEventListener('abort', () => {
          aborted = true;
        });

        return new Response(stream.readable.pipeThrough(new TextEncoderStream()), {
          headers: { 'content-type': 'text/event-stream' },
        });
      },
    }),
  ).toEqual([{ id: 'bad', reason: 'invalid' }]);

  await writer.write('event: dashboard\ndata: {"ok":true}\n\n');
  await until(() => sent.length === 3);

  expect(sent.map((item) => item.event)).toEqual([
    MULTIPLEX_EVENTS.session,
    MULTIPLEX_EVENTS.channelOpen,
    MULTIPLEX_EVENTS.channelEvent,
  ]);
  expect(JSON.parse(sent[2].data)).toEqual({
    id: '1',
    event: 'dashboard',
    data: '{"ok":true}',
  });

  expect(hub.closeChannels(id, 'owner-b', ['1'])).toBe(false);
  expect(hub.closeChannels(id, 'owner-a', ['1'])).toBe(true);
  expect(aborted).toBe(true);
  await writer.closed.catch(() => {});
  expect(sent).toHaveLength(3);

  session!.dispose();
});

test('multiplex hub enforces the channel cap and distinguishes refused from ended child streams', async () => {
  const hub = createMultiplexHub();
  const { sent, sink, until } = recordingSink();
  const session = hub.openSession('owner-a', sink)!;

  const channels = Array.from({ length: MAX_MULTIPLEX_CHANNELS }, (_, index) => ({
    id: String(index),
    path: '/api/events',
  }));

  expect(
    hub.openChannels({
      id: session.id,
      owner: 'owner-a',
      channels,
      baseUrl: 'http://127.0.0.1:3141',
      headers: new Headers(),
      dispatch: () => new Promise<Response>(() => {}),
    }),
  ).toEqual([]);

  expect(
    hub.openChannels({
      id: session.id,
      owner: 'owner-a',
      channels: [
        { id: 'overflow', path: '/api/events' },
        { id: '0', path: '/api/events' },
        { id: '1', path: '/api/push/notices' },
        { id: '2', path: '/api/needs/events' },
      ],
      baseUrl: 'http://127.0.0.1:3141',
      headers: new Headers(),
      dispatch: async (request) => {
        const path = new URL(request.url).pathname;

        if (path === '/api/events') {
          return new Response(null, { status: 404 });
        }

        if (path === '/api/push/notices') {
          return Response.json({ ok: true });
        }

        return new Response(new ReadableStream({ start: (controller) => controller.close() }), {
          headers: { 'content-type': 'text/event-stream' },
        });
      },
    }),
  ).toEqual([{ id: 'overflow', reason: 'full' }]);

  const ends = () => sent.filter((item) => item.event === MULTIPLEX_EVENTS.channelEnd);

  await until(() => ends().length === 3);

  const ended = ends().map((item) => JSON.parse(item.data));

  expect(ended).toContainEqual({ id: '0', reason: 'refused' });
  expect(ended).toContainEqual({ id: '1', reason: 'refused' });
  expect(ended).toContainEqual({ id: '2', reason: 'ended' });

  hub.closeAll();
});

test('overflowing channel is evicted alone and frees its queued bytes while sibling channels keep receiving', async () => {
  const hub = createMultiplexHub();
  const writers = new Map<string, WritableStreamDefaultWriter<string>>();
  const aborted = new Set<string>();
  const ready = Promise.withResolvers<void>();
  const evicted = Promise.withResolvers<void>();
  let sessionId = '';

  const stream = createMultiplexStream({ backlog: 4096, channelBacklog: 1024 }, (sink) => {
    const session = hub.openSession('owner-a', sink)!;

    sessionId = session.id;

    return session.dispose;
  });

  const reader = stream.getReader();
  const initial = await readParsedEvents(reader, (events) => events.length >= 1);

  expect(initial[0]?.event).toBe(MULTIPLEX_EVENTS.session);

  hub.openChannels({
    id: sessionId,
    owner: 'owner-a',
    channels: [
      { id: 'flood', path: '/api/terminals/home/events' },
      { id: 'quiet', path: '/api/events' },
    ],
    baseUrl: 'http://127.0.0.1:3141',
    headers: new Headers(),
    dispatch: async (request) => {
      const path = new URL(request.url).pathname;
      const pipe = new TransformStream<string, string>();

      writers.set(path, pipe.writable.getWriter());
      request.signal.addEventListener('abort', () => {
        aborted.add(path);

        if (path === '/api/terminals/home/events') evicted.resolve();
      });

      if (writers.size === 2) {
        ready.resolve();
      }

      return new Response(pipe.readable.pipeThrough(new TextEncoderStream()), {
        headers: { 'content-type': 'text/event-stream' },
      });
    },
  });

  await ready.promise;

  const floodWriter = writers.get('/api/terminals/home/events')!;
  const quietWriter = writers.get('/api/events')!;
  const chunk = `event: data\ndata: "${'y'.repeat(400)}"\n\n`;

  for (let count = 0; count < 8 && !aborted.has('/api/terminals/home/events'); count += 1) {
    await floodWriter.write(chunk).catch(() => {});
    await Promise.resolve();
  }

  await quietWriter.write('event: dashboard\ndata: {"seq":1}\n\n');
  await evicted.promise;

  expect(aborted.has('/api/terminals/home/events')).toBe(true);
  expect(aborted.has('/api/events')).toBe(false);

  const resumed = await readParsedEvents(reader, (events) =>
    events.some(
      (item) =>
        item.event === MULTIPLEX_EVENTS.channelEvent && JSON.parse(item.data).data === '{"seq":1}',
    ),
  );

  expect(resumed).toContainEqual({
    event: MULTIPLEX_EVENTS.channelEnd,
    data: JSON.stringify({ id: 'flood', reason: 'evicted' }),
  });
  expect(
    resumed.filter(
      (item) =>
        item.event === MULTIPLEX_EVENTS.channelEvent && JSON.parse(item.data).id === 'flood',
    ),
  ).toEqual([]);

  await quietWriter.write('event: dashboard\ndata: {"seq":2}\n\n');

  const followUp = await readParsedEvents(reader, (events) => events.length >= 1);

  expect(followUp).toEqual([
    {
      event: MULTIPLEX_EVENTS.channelEvent,
      data: JSON.stringify({ id: 'quiet', event: 'dashboard', data: '{"seq":2}' }),
    },
  ]);

  await reader.cancel();
  hub.closeAll();
});

test('single oversized channel event evicts only that channel and keeps the parent open', async () => {
  const hub = createMultiplexHub();
  const writers = new Map<string, WritableStreamDefaultWriter<string>>();
  const aborted = new Set<string>();
  const ready = Promise.withResolvers<void>();
  const evicted = Promise.withResolvers<void>();
  let sessionId = '';

  const stream = createMultiplexStream({ backlog: 1024 }, (sink) => {
    const session = hub.openSession('owner-a', sink)!;

    sessionId = session.id;

    return session.dispose;
  });

  const reader = stream.getReader();

  await readParsedEvents(reader, (events) => events.length >= 1);

  hub.openChannels({
    id: sessionId,
    owner: 'owner-a',
    channels: [
      { id: 'huge', path: '/api/terminals/home/events' },
      { id: 'quiet', path: '/api/events' },
    ],
    baseUrl: 'http://127.0.0.1:3141',
    headers: new Headers(),
    dispatch: async (request) => {
      const path = new URL(request.url).pathname;
      const pipe = new TransformStream<string, string>();

      writers.set(path, pipe.writable.getWriter());
      request.signal.addEventListener('abort', () => {
        aborted.add(path);

        if (path === '/api/terminals/home/events') evicted.resolve();
      });

      if (writers.size === 2) {
        ready.resolve();
      }

      return new Response(pipe.readable.pipeThrough(new TextEncoderStream()), {
        headers: { 'content-type': 'text/event-stream' },
      });
    },
  });

  await ready.promise;
  await writers
    .get('/api/terminals/home/events')!
    .write(`event: data\ndata: "${'x'.repeat(2048)}"\n\n`)
    .catch(() => {});
  await writers.get('/api/events')!.write('event: dashboard\ndata: {"ok":true}\n\n');
  await evicted.promise;

  expect(aborted.has('/api/terminals/home/events')).toBe(true);
  expect(aborted.has('/api/events')).toBe(false);

  const drained = await readParsedEvents(reader, (events) =>
    events.some((item) => item.event === MULTIPLEX_EVENTS.channelEvent),
  );

  expect(drained).toContainEqual({
    event: MULTIPLEX_EVENTS.channelEnd,
    data: JSON.stringify({ id: 'huge', reason: 'evicted' }),
  });
  expect(drained).toContainEqual({
    event: MULTIPLEX_EVENTS.channelEvent,
    data: JSON.stringify({ id: 'quiet', event: 'dashboard', data: '{"ok":true}' }),
  });

  await reader.cancel();
  hub.closeAll();
});

test('releases sessions and channels cleanly across repeated connect and close churn', async () => {
  const hub = createMultiplexHub();
  const rounds = MAX_MULTIPLEX_SESSIONS * 4;
  let aborted = 0;

  for (let index = 0; index < rounds; index += 1) {
    let sessionId = '';

    const stream = createMultiplexStream({ backlog: 4096 }, (sink) => {
      const session = hub.openSession('owner-churn', sink);

      expect(session).toBeDefined();
      sessionId = session!.id;

      return session!.dispose;
    });

    const reader = stream.getReader();

    await readParsedEvents(reader, (events) => events.length >= 1);

    const ready = Promise.withResolvers<void>();

    const rejected = hub.openChannels({
      id: sessionId,
      owner: 'owner-churn',
      channels: [{ id: `ch-${index}`, path: '/api/events' }],
      baseUrl: 'http://127.0.0.1:3141',
      headers: new Headers(),
      dispatch: async (request) => {
        const pipe = new TransformStream<string, string>();

        request.signal.addEventListener('abort', () => {
          aborted += 1;
        });
        ready.resolve();

        return new Response(pipe.readable.pipeThrough(new TextEncoderStream()), {
          headers: { 'content-type': 'text/event-stream' },
        });
      },
    });

    expect(rejected).toEqual([]);
    await ready.promise;

    if (index % 2 === 0) {
      expect(hub.closeChannels(sessionId, 'owner-churn', [`ch-${index}`])).toBe(true);
    }

    await reader.cancel();
  }

  expect(aborted).toBe(rounds);
  hub.closeAll();
});

const createChunkedSseClient = (port: number) => {
  const socket = createConnection({ host: '127.0.0.1', port });
  const events: { event: string; data: string }[] = [];
  const waiters: (() => void)[] = [];
  const decoder = new TextDecoder();

  const parser = createParser({
    onEvent: ({ event = 'message', data }) => {
      events.push({ event, data });

      for (const wake of waiters.splice(0)) wake();
    },
  });

  let raw: Buffer = Buffer.alloc(0);
  let headersDone = false;

  const consumeChunks = () => {
    while (raw.length > 0) {
      const lineEnd = raw.indexOf('\r\n');

      if (lineEnd === -1) return;

      const size = Number.parseInt(raw.subarray(0, lineEnd).toString('ascii'), 16);

      if (size === 0) {
        raw = Buffer.alloc(0);

        return;
      }

      const bodyStart = lineEnd + 2;
      const bodyEnd = bodyStart + size;

      if (raw.length < bodyEnd + 2) return;

      parser.feed(decoder.decode(raw.subarray(bodyStart, bodyEnd), { stream: true }));
      raw = raw.subarray(bodyEnd + 2);
    }
  };

  socket.on('data', (chunk: Buffer) => {
    raw = raw.length === 0 ? chunk : Buffer.concat([raw, chunk]);

    if (!headersDone) {
      const headerEnd = raw.indexOf('\r\n\r\n');

      if (headerEnd === -1) return;

      headersDone = true;
      raw = raw.subarray(headerEnd + 4);
    }

    consumeChunks();
  });

  const waitUntil = async (predicate: () => boolean) => {
    while (!predicate()) {
      await new Promise<void>((resolve) => {
        waiters.push(resolve);
      });
    }
  };

  return { socket, events, waitUntil };
};

test('evicts a flooding channel under real TCP backpressure while a sibling still delivers and memory stays bounded', async () => {
  const hub = createMultiplexHub();
  const writers = new Map<string, WritableStreamDefaultWriter<string>>();
  const aborted = new Set<string>();
  const ready = Promise.withResolvers<void>();
  const evicted = Promise.withResolvers<void>();

  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    idleTimeout: 0,
    fetch: () =>
      new Response(
        createMultiplexStream(
          { backlog: 512 * 1024, channelBacklog: 128 * 1024 },
          (sink) => hub.openSession('owner-a', sink)!.dispose,
        ),
        { headers: { 'content-type': 'text/event-stream' } },
      ),
  });

  const client = createChunkedSseClient(server.port!);

  try {
    await new Promise<void>((resolve) => {
      client.socket.once('connect', resolve);
    });
    client.socket.write(
      'GET /streams HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: keep-alive\r\n\r\n',
    );
    await client.waitUntil(() => client.events.length >= 1);

    const sessionId: string = JSON.parse(client.events[0].data);

    client.socket.pause();

    const rejected = hub.openChannels({
      id: sessionId,
      owner: 'owner-a',
      channels: [
        { id: 'flood', path: '/api/terminals/home/events' },
        { id: 'quiet', path: '/api/events' },
      ],
      baseUrl: 'http://127.0.0.1:3141',
      headers: new Headers(),
      dispatch: async (request) => {
        const path = new URL(request.url).pathname;
        const pipe = new TransformStream<string, string>();

        writers.set(path, pipe.writable.getWriter());
        request.signal.addEventListener('abort', () => {
          aborted.add(path);

          if (path === '/api/terminals/home/events') evicted.resolve();
        });

        if (writers.size === 2) ready.resolve();

        return new Response(pipe.readable.pipeThrough(new TextEncoderStream()), {
          headers: { 'content-type': 'text/event-stream' },
        });
      },
    });

    expect(rejected).toEqual([]);
    await ready.promise;

    const baselineBuffers = process.memoryUsage().arrayBuffers;
    const floodWriter = writers.get('/api/terminals/home/events')!;
    const quietWriter = writers.get('/api/events')!;
    const payload = `event: data\ndata: "${'y'.repeat(64 * 1024)}"\n\n`;
    const maxBytes = 32 * 1024 * 1024;
    let written = 0;

    while (!aborted.has('/api/terminals/home/events') && written < maxBytes) {
      written += payload.length;
      await Promise.race([floodWriter.write(payload).catch(() => {}), evicted.promise]);
      // oxlint-disable-next-line visor/test-sleeps -- a turn of the event loop lets the socket flush so real TCP backpressure builds, which no event marks
      await Bun.sleep(1);
    }

    expect(aborted.has('/api/terminals/home/events')).toBe(true);
    expect(aborted.has('/api/events')).toBe(false);
    expect(written).toBeLessThan(maxBytes);
    expect(process.memoryUsage().arrayBuffers - baselineBuffers).toBeLessThan(16 * 1024 * 1024);

    await quietWriter.write('event: dashboard\ndata: {"alive":true}\n\n');
    client.socket.resume();

    await client.waitUntil(
      () =>
        client.events.some(
          (item) =>
            item.event === MULTIPLEX_EVENTS.channelEnd &&
            item.data === JSON.stringify({ id: 'flood', reason: 'evicted' }),
        ) &&
        client.events.some(
          (item) =>
            item.event === MULTIPLEX_EVENTS.channelEvent &&
            item.data ===
              JSON.stringify({ id: 'quiet', event: 'dashboard', data: '{"alive":true}' }),
        ),
    );

    await quietWriter.write('event: dashboard\ndata: {"seq":2}\n\n');
    await client.waitUntil(() =>
      client.events.some(
        (item) =>
          item.event === MULTIPLEX_EVENTS.channelEvent &&
          item.data === JSON.stringify({ id: 'quiet', event: 'dashboard', data: '{"seq":2}' }),
      ),
    );
  } finally {
    client.socket.destroy();
    hub.closeAll();
    await server.stop(true);
  }
});
