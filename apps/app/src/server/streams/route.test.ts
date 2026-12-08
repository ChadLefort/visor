import { expect, test } from 'bun:test';
import { createConnection } from 'node:net';

import { MULTIPLEX_EVENTS } from '@visor/shared/streams/multiplex';
import { createParser } from 'eventsource-parser';
import { Hono } from 'hono';

import { failure } from '~/lib/http/middleware.server';
import type { ApiEnv } from '~/lib/http/middleware.server';

import { createStreamRoutes } from './route';

const readEvents = (body: ReadableStream<Uint8Array>) => {
  const events: { event: string; data: string }[] = [];
  const waiters: (() => void)[] = [];
  const reader = body.getReader();
  const decoder = new TextDecoder();

  const parser = createParser({
    onEvent: ({ event = 'message', data }) => {
      events.push({ event, data });

      for (const wake of waiters.splice(0)) wake();
    },
  });

  const reading = (async () => {
    try {
      for (let read = await reader.read(); !read.done; read = await reader.read()) {
        parser.feed(decoder.decode(read.value, { stream: true }));
      }
    } catch {
      // Closed by the test aborting the parent stream.
    }
  })();

  const waitFor = async (count: number) => {
    while (events.length < count) {
      await new Promise<void>((resolve) => {
        waiters.push(resolve);
      });
    }
  };

  return {
    events,
    waitFor,
    stop: async () => {
      await reader.cancel().catch(() => {});
      await reading;
    },
  };
};

const setup = (
  dispatch: (request: Request, address: string) => Promise<Response>,
  options?: Parameters<typeof createStreamRoutes>[2],
) => {
  const streams = new Set<() => void>();
  const app = new Hono<ApiEnv>();

  app.onError(failure);
  app.use('*', async (c, next) => {
    const sessionId = c.req.header('x-test-session') ?? 'session-a';

    c.set('session', {
      sessionId,
      owner: { id: 'owner-1', name: 'Owner' },
    } as ApiEnv['Variables']['session']);
    c.set('authorized', async () => true);
    await next();
  });
  app.route(
    '/api',
    createStreamRoutes(
      () => ({ streams, authorized: async () => true, heartbeat: 60_000 }),
      dispatch,
      options,
    ),
  );

  return { app, streams };
};

test('multiplexes sub-streams, preserves client address, rejects other sessions, and aborts on disconnect', async () => {
  const opened: { path: string; address: string; signal: AbortSignal }[] = [];
  const writers = new Map<string, WritableStreamDefaultWriter<string>>();

  const { app, streams } = setup(async (request, address) => {
    const path = new URL(request.url).pathname;
    const pipe = new TransformStream<string, string>();

    opened.push({ path, address, signal: request.signal });
    writers.set(path, pipe.writable.getWriter());

    return new Response(pipe.readable.pipeThrough(new TextEncoderStream()), {
      headers: { 'content-type': 'text/event-stream' },
    });
  });

  const controller = new AbortController();

  const response = await app.fetch(
    new Request('http://127.0.0.1:3141/api/streams', { signal: controller.signal }),
    { address: '192.168.1.40' },
  );

  expect(response.status).toBe(200);

  const reader = readEvents(response.body!);

  await reader.waitFor(1);
  expect(reader.events[0]?.event).toBe(MULTIPLEX_EVENTS.session);

  const id: string = JSON.parse(reader.events[0].data);

  const wrongSession = await app.fetch(
    new Request(`http://127.0.0.1:3141/api/streams/${id}/open`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-test-session': 'session-b' },
      body: JSON.stringify({ channels: [{ id: '1', path: '/api/events' }] }),
    }),
    { address: '192.168.1.40' },
  );

  expect(wrongSession.status).toBe(410);

  const openMixed = await app.fetch(
    new Request(`http://127.0.0.1:3141/api/streams/${id}/open`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        channels: [
          { id: 'bad', path: '/api/code/file?path=a.ts' },
          { id: 'c1', path: '/api/events' },
          { id: 'c2', path: '/api/needs/events?timeZone=UTC' },
        ],
      }),
    }),
    { address: '192.168.1.40' },
  );

  expect(openMixed.status).toBe(200);
  expect(await openMixed.json()).toEqual({
    ok: true,
    rejected: [{ id: 'bad', reason: 'invalid' }],
  });
  await reader.waitFor(3);

  expect(opened.map((entry) => [entry.path, entry.address])).toEqual([
    ['/api/events', '192.168.1.40'],
    ['/api/needs/events', '192.168.1.40'],
  ]);

  await writers.get('/api/needs/events')!.write('event: needs\ndata: {"rows":[]}\n\n');
  await reader.waitFor(4);
  expect(reader.events[3]).toEqual({
    event: MULTIPLEX_EVENTS.channelEvent,
    data: JSON.stringify({ id: 'c2', event: 'needs', data: '{"rows":[]}' }),
  });

  const closeOne = await app.fetch(
    new Request(`http://127.0.0.1:3141/api/streams/${id}/close`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ids: ['c1'] }),
    }),
    { address: '192.168.1.40' },
  );

  expect(closeOne.status).toBe(200);
  expect(opened[0]?.signal.aborted).toBe(true);
  expect(opened[1]?.signal.aborted).toBe(false);

  controller.abort();
  await reader.stop();
  expect(opened[1]?.signal.aborted).toBe(true);
  expect(streams.size).toBe(0);
});

test('refuses new stream sessions past the concurrent session limit', async () => {
  const { app, streams } = setup(async () => new Response(null, { status: 404 }), {
    maxSessions: 1,
  });

  const first = await app.fetch(new Request('http://127.0.0.1:3141/api/streams'), {
    address: '127.0.0.1',
  });

  const second = await app.fetch(new Request('http://127.0.0.1:3141/api/streams'), {
    address: '127.0.0.1',
  });

  expect(first.status).toBe(200);
  expect(second.status).toBe(503);

  for (const close of streams) close();

  await first.body?.cancel();
});

test('does not leak a session slot when a stream request is already aborted', async () => {
  const { app, streams } = setup(async () => new Response(null, { status: 404 }), {
    maxSessions: 1,
  });

  const controller = new AbortController();

  controller.abort();

  const aborted = await app.fetch(
    new Request('http://127.0.0.1:3141/api/streams', { signal: controller.signal }),
    { address: '127.0.0.1' },
  );

  expect(aborted.status).toBe(200);
  expect(await aborted.text()).toBe('');
  expect(streams.size).toBe(0);

  const live = await app.fetch(new Request('http://127.0.0.1:3141/api/streams'), {
    address: '127.0.0.1',
  });

  expect(live.status).toBe(200);

  for (const close of streams) close();

  await live.body?.cancel();
});

test('ends only the flooding channel over the stream route while keeping the parent and sibling alive', async () => {
  const writers = new Map<string, WritableStreamDefaultWriter<string>>();
  const aborted = new Set<string>();
  const ready = Promise.withResolvers<void>();

  const { app, streams } = setup(
    async (request) => {
      const path = new URL(request.url).pathname;
      const pipe = new TransformStream<string, string>();

      writers.set(path, pipe.writable.getWriter());
      request.signal.addEventListener('abort', () => aborted.add(path));

      if (writers.size === 2) ready.resolve();

      return new Response(pipe.readable.pipeThrough(new TextEncoderStream()), {
        headers: { 'content-type': 'text/event-stream' },
      });
    },
    { backlog: 4096, channelBacklog: 1024 },
  );

  const controller = new AbortController();

  const response = await app.fetch(
    new Request('http://127.0.0.1:3141/api/streams', { signal: controller.signal }),
    { address: '127.0.0.1' },
  );

  const rawReader = response.body!.getReader();
  const decoder = new TextDecoder();
  const events: { event: string; data: string }[] = [];

  const parser = createParser({
    onEvent: ({ event = 'message', data }) => events.push({ event, data }),
  });

  const firstChunk = await rawReader.read();

  parser.feed(decoder.decode(firstChunk.value, { stream: true }));

  const id: string = JSON.parse(events[0].data);

  const opened = await app.fetch(
    new Request(`http://127.0.0.1:3141/api/streams/${id}/open`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        channels: [
          { id: 'term', path: '/api/terminals/home/events' },
          { id: 'dash', path: '/api/events' },
        ],
      }),
    }),
    { address: '127.0.0.1' },
  );

  expect(opened.status).toBe(200);
  await ready.promise;

  const termWriter = writers.get('/api/terminals/home/events')!;
  const dashWriter = writers.get('/api/events')!;
  const burst = `event: data\ndata: "${'y'.repeat(400)}"\n\n`;

  for (let count = 0; count < 8 && !aborted.has('/api/terminals/home/events'); count += 1) {
    await termWriter.write(burst).catch(() => {});
    await Promise.resolve();
  }

  await dashWriter.write('event: dashboard\ndata: {"alive":true}\n\n');
  await Bun.sleep(10);

  expect(aborted.has('/api/terminals/home/events')).toBe(true);
  expect(aborted.has('/api/events')).toBe(false);
  expect(streams.size).toBe(1);

  while (!events.some((item) => item.event === MULTIPLEX_EVENTS.channelEvent)) {
    const read = await rawReader.read();

    if (read.done) break;

    parser.feed(decoder.decode(read.value, { stream: true }));
  }

  expect(events).toContainEqual({
    event: MULTIPLEX_EVENTS.channelEnd,
    data: JSON.stringify({ id: 'term', reason: 'evicted' }),
  });
  expect(events).toContainEqual({
    event: MULTIPLEX_EVENTS.channelEvent,
    data: JSON.stringify({ id: 'dash', event: 'dashboard', data: '{"alive":true}' }),
  });

  controller.abort();
  await rawReader.cancel();
  expect(streams.size).toBe(0);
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
  const writers = new Map<string, WritableStreamDefaultWriter<string>>();
  const aborted = new Set<string>();
  const ready = Promise.withResolvers<void>();
  const evicted = Promise.withResolvers<void>();

  const { app, streams } = setup(
    async (request) => {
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
    { backlog: 512 * 1024, channelBacklog: 128 * 1024 },
  );

  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    idleTimeout: 0,
    fetch: (request) => app.fetch(request, { address: '127.0.0.1' }),
  });

  const client = createChunkedSseClient(server.port!);

  try {
    await new Promise<void>((resolve) => {
      client.socket.once('connect', resolve);
    });
    client.socket.write(
      'GET /api/streams HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: keep-alive\r\n\r\n',
    );
    await client.waitUntil(() => client.events.length >= 1);

    const sessionId: string = JSON.parse(client.events[0].data);

    client.socket.pause();

    const openResponse = await fetch(
      `http://127.0.0.1:${server.port}/api/streams/${sessionId}/open`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          channels: [
            { id: 'flood', path: '/api/terminals/home/events' },
            { id: 'quiet', path: '/api/events' },
          ],
        }),
      },
    );

    expect(openResponse.status).toBe(200);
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
      await Bun.sleep(1);
    }

    expect(aborted.has('/api/terminals/home/events')).toBe(true);
    expect(aborted.has('/api/events')).toBe(false);
    expect(streams.size).toBe(1);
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

    for (const close of streams) close();

    await server.stop(true);
  }
});
