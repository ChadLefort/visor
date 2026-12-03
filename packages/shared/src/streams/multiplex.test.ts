import { expect, test } from 'bun:test';

import { isMultiplexedStreamPath, MAX_MULTIPLEX_CHANNELS, MULTIPLEX_EVENTS } from './multiplex';
import { createMultiplexHub, createSseParser } from './multiplex-hub';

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
    '/api/frame/stream',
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
    '/api/events#frag',
    '/api/events\r\nX-Injected: 1',
    'api/events',
    '',
  ]) {
    expect(isMultiplexedStreamPath(rejected)).toBe(false);
  }
});

test('parses SSE events across split CRLF boundaries, comments, empty payloads, and multiline data', () => {
  const received: [string, string][] = [];
  const parser = createSseParser((event, data) => received.push([event, data]));

  parser.feed(': ping\r\n\r\nevent: ping\ndata:\n\n');
  parser.feed('event: patch\r');
  parser.feed('\ndata: line one\r\ndata:line two\r\n\r');
  parser.feed('\ndata: default event\n\n');
  parser.feed('event: ignored-without-data\n\n');
  parser.feed('data: trailing-without-blank-line');
  parser.finish();

  expect(received).toEqual([
    ['ping', ''],
    ['patch', 'line one\nline two'],
    ['message', 'default event'],
  ]);
});

test('multiplex hub isolates owners, forwards channel lifecycle, and aborts closed channels', async () => {
  const hub = createMultiplexHub();
  const sent: { event: string; data: string }[] = [];
  const stream = new TransformStream<string, string>();
  const writer = stream.writable.getWriter();
  let aborted = false;

  const session = hub.openSession('owner-a', {
    send: (event, data) => sent.push({ event, data }),
    closed: () => false,
  });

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
  ).toBe('gone');

  expect(
    hub.openChannels({
      id,
      owner: 'owner-a',
      channels: [{ id: '1', path: '/api/settings' }],
      baseUrl: 'http://127.0.0.1:3141',
      headers: new Headers(),
      dispatch: async () => new Response(),
    }),
  ).toBe('invalid');

  expect(
    hub.openChannels({
      id,
      owner: 'owner-a',
      channels: [{ id: '1', path: '/api/events' }],
      baseUrl: 'http://127.0.0.1:3141',
      headers: new Headers({ 'content-type': 'application/json', 'x-visor-loopback': 'forged' }),
      dispatch: async (request) => {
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
  ).toBe('ok');

  await writer.write('event: dashboard\ndata: {"ok":true}\n\n');
  await Bun.sleep(10);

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
  await Bun.sleep(10);
  expect(sent).toHaveLength(3);

  session!.dispose();
});

test('multiplex hub enforces the per-session channel cap and sends channel-end when upstream closes', async () => {
  const hub = createMultiplexHub();
  const sent: { event: string; data: string }[] = [];

  const session = hub.openSession('owner-a', {
    send: (event, data) => sent.push({ event, data }),
    closed: () => false,
  })!;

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
  ).toBe('ok');

  expect(
    hub.openChannels({
      id: session.id,
      owner: 'owner-a',
      channels: [{ id: 'overflow', path: '/api/events' }],
      baseUrl: 'http://127.0.0.1:3141',
      headers: new Headers(),
      dispatch: async () => new Response(null, { status: 404 }),
    }),
  ).toBe('full');

  expect(
    hub.openChannels({
      id: session.id,
      owner: 'owner-a',
      channels: [{ id: '0', path: '/api/events' }],
      baseUrl: 'http://127.0.0.1:3141',
      headers: new Headers(),
      dispatch: async () => new Response(null, { status: 404 }),
    }),
  ).toBe('ok');

  await Bun.sleep(10);
  expect(sent.at(-1)).toEqual({
    event: MULTIPLEX_EVENTS.channelEnd,
    data: JSON.stringify({ id: '0' }),
  });

  hub.closeAll();
});
