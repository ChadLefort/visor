import { expect, test } from 'bun:test';

import { MAX_MULTIPLEX_SESSIONS, MULTIPLEX_EVENTS } from '@visor/shared/streams/multiplex';
import { PATCH_GROWTH_HEADERS, wantsPatchGrowth } from '@visor/shared/streams/snapshot-patch';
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

const setup = (dispatch: (request: Request, address: string) => Promise<Response>) => {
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
    ),
  );

  return { app, streams };
};

test('multiplexes sub-streams, preserves client address and headers, rejects other sessions, and aborts on disconnect', async () => {
  const opened: { path: string; address: string; signal: AbortSignal; grows: boolean }[] = [];
  const writers = new Map<string, WritableStreamDefaultWriter<string>>();

  const { app, streams } = setup(async (request, address) => {
    const path = new URL(request.url).pathname;
    const pipe = new TransformStream<string, string>();

    opened.push({
      path,
      address,
      signal: request.signal,
      grows: wantsPatchGrowth(request.headers),
    });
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
      headers: { 'content-type': 'application/json', ...PATCH_GROWTH_HEADERS },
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

  expect(opened.map((entry) => [entry.path, entry.address, entry.grows])).toEqual([
    ['/api/events', '192.168.1.40', true],
    ['/api/needs/events', '192.168.1.40', true],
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

test('a Rex snapshot with full scrollback arrives, with the size sent behind it', async () => {
  const snapshot = 'x'.repeat(24 * 1024 * 1024);

  const { app } = setup(
    async () =>
      new Response(`event: snapshot\ndata: ${snapshot}\n\nevent: resize\ndata: {}\n\n`, {
        headers: { 'content-type': 'text/event-stream' },
      }),
  );

  const response = await app.fetch(new Request('http://127.0.0.1:3141/api/streams'), {
    address: '127.0.0.1',
  });

  const reader = readEvents(response.body!);

  await reader.waitFor(1);
  await app.fetch(
    new Request(`http://127.0.0.1:3141/api/streams/${JSON.parse(reader.events[0].data)}/open`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ channels: [{ id: 'c1', path: '/api/rex/blocks/s/b/events' }] }),
    }),
    { address: '127.0.0.1' },
  );
  await reader.waitFor(4);

  expect(
    reader.events
      .filter(({ event }) => event === MULTIPLEX_EVENTS.channelEvent)
      .map(({ data }) => {
        const sent = JSON.parse(data);

        return [sent.event, sent.data.length];
      }),
  ).toEqual([
    ['snapshot', snapshot.length],
    ['resize', 2],
  ]);
  await reader.stop();
});

const openStreams = async (app: Hono<ApiEnv>, count: number) => {
  const responses: Response[] = [];

  for (let index = 0; index < count; index += 1) {
    responses.push(
      await app.fetch(new Request('http://127.0.0.1:3141/api/streams'), { address: '127.0.0.1' }),
    );
  }

  return responses;
};

test('refuses new stream sessions past the concurrent session limit', async () => {
  const { app, streams } = setup(async () => new Response(null, { status: 404 }));
  const admitted = await openStreams(app, MAX_MULTIPLEX_SESSIONS);
  const [refused] = await openStreams(app, 1);

  expect(admitted.every((response) => response.status === 200)).toBe(true);
  expect(refused?.status).toBe(503);

  for (const close of streams) close();

  for (const response of admitted) await response.body?.cancel();
});

test('does not leak a session slot when a stream request is already aborted', async () => {
  const { app, streams } = setup(async () => new Response(null, { status: 404 }));
  const controller = new AbortController();

  controller.abort();

  const aborted = await app.fetch(
    new Request('http://127.0.0.1:3141/api/streams', { signal: controller.signal }),
    { address: '127.0.0.1' },
  );

  expect(aborted.status).toBe(200);
  expect(await aborted.text()).toBe('');
  expect(streams.size).toBe(0);

  const live = await openStreams(app, MAX_MULTIPLEX_SESSIONS);

  expect(live.every((response) => response.status === 200)).toBe(true);

  for (const close of streams) close();

  for (const response of live) await response.body?.cancel();
});
