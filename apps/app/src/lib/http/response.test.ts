import { expect, test } from 'bun:test';

import { publicFailure } from '../public-error.server';
import {
  BODY_TIMEOUT,
  bodyDeadline,
  ownedEventStream,
  ownStream,
  pageHeaders,
  readBody,
  securityHeaders,
} from './response.server';

const policy = (headers: Record<string, string> | Headers) =>
  headers instanceof Headers
    ? (headers.get('Content-Security-Policy') ?? '')
    : (headers['Content-Security-Policy'] ?? '');

const directive = (csp: string, name: string) =>
  csp
    .split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${name} `));

test('nothing can frame the app until other instances are listed', () => {
  const csp = policy(securityHeaders('nonce'));

  expect(directive(csp, 'frame-ancestors')).toBe("frame-ancestors 'none'");
  expect(directive(csp, 'frame-src')).toBe("frame-src 'self'");
});

test('listed instances, and only they, frame the app and are framed by it', () => {
  const instances = ['https://visor-tower.example.com', 'https://pi-mac.example.com'];
  const csp = policy(securityHeaders('nonce', instances));

  expect(directive(csp, 'frame-ancestors')).toBe(`frame-ancestors ${instances.join(' ')}`);
  expect(directive(csp, 'frame-src')).toBe(`frame-src 'self' ${instances.join(' ')}`);
  expect(directive(csp, 'script-src')).toContain("'nonce-nonce'");
});

test("a route's own policy, like a sandboxed artifact's, is kept", () => {
  const own = "default-src 'none'; sandbox";
  const instances = ['https://visor-tower.example.com'];

  const artifact = pageHeaders(
    new Headers({ 'Content-Security-Policy': own, 'Cache-Control': 'private' }),
    'nonce',
    instances,
  );

  expect(policy(artifact)).toBe(own);
  expect(artifact.get('Cache-Control')).toBe('private');
  expect(artifact.get('X-Content-Type-Options')).toBe('nosniff');

  const page = pageHeaders(new Headers(), 'nonce', instances);

  expect(policy(page)).toBe(policy(securityHeaders('nonce', instances)));
  expect(page.get('Cache-Control')).toBe('no-store');
});

test('a body still arriving at its deadline is cancelled and refused as too slow', async () => {
  let cancelled = false;

  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new TextEncoder().encode('{"password":'));
    },
    cancel() {
      cancelled = true;
    },
  });

  const request = new Request('http://127.0.0.1/api/auth/sign-in', {
    method: 'POST',
    body,
  });

  const error = await readBody(request, 1024, 20).catch((error: unknown) => error);

  expect(error).toBeInstanceOf(Error);
  expect(publicFailure(error)).toEqual({ status: 408, code: 'body-timeout', error: BODY_TIMEOUT });
  expect(cancelled).toBe(true);
});

test('a body its client stops sending reads as cancelled, not as a failure', async () => {
  const client = new AbortController();

  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new TextEncoder().encode('{"a":'));
    },
  });

  const request = new Request('http://127.0.0.1/api/x', {
    method: 'POST',
    body,
    signal: client.signal,
  });

  const reading = readBody(request, 1024, 5000).catch((error: unknown) => error);

  client.abort();

  expect(await reading).toMatchObject({ name: 'AbortError' });
});

test('a body that arrives in time is read, and big bodies get longer', async () => {
  const request = new Request('http://127.0.0.1/api/x', { method: 'POST', body: '{"a":1}' });

  expect(await readBody(request, 1024, 1000)).toEqual({ a: 1 });
  expect(bodyDeadline(65_536)).toBeLessThan(11_000);
  expect(bodyDeadline(35_000_000)).toBeGreaterThan(4 * 60_000);
});

test('a stream pings with a comment each beat and names every nth ping, if asked', async () => {
  const request = new Request('http://127.0.0.1/events');
  const streams = new Set<() => void>();
  const hooks = { streams, authorized: async () => true, heartbeat: 5 };

  const read = async (options: Parameters<typeof ownedEventStream>[2]) => {
    const response = ownedEventStream(request, hooks, options, () => () => {});
    const reader = response.body?.getReader();
    const decoder = new TextDecoder();
    let text = '';

    while (reader && text.split('\n\n').length <= 7) {
      const { value } = await reader.read();

      text += decoder.decode(value);
    }

    await reader?.cancel();

    return text.split('\n\n').slice(0, 7);
  };

  const named = await read({
    backlog: 1024,
    namedPing: { text: 'event: ping\ndata: {}\n\n', every: 3 },
  });

  expect(named).toEqual([
    ': ping',
    ': ping',
    'event: ping\ndata: {}',
    ': ping',
    ': ping',
    'event: ping\ndata: {}',
    ': ping',
  ]);
  expect(await read({ backlog: 1024 })).toEqual(Array.from({ length: 7 }, () => ': ping'));
  expect(streams.size).toBe(0);
});

test('a client that falls a whole backlog behind is cut off with an error', async () => {
  const streams = new Set<() => void>();

  const response = ownedEventStream(
    new Request('http://127.0.0.1/events'),
    { streams, authorized: async () => true },
    { backlog: 64 },
    ({ write }) => {
      write('x'.repeat(40));
      write('y'.repeat(40));

      return () => {};
    },
  );

  const ended = await response.body?.getReader().closed.then(
    () => 'closed',
    (error: unknown) => (error instanceof Error ? error.message : ''),
  );

  expect(ended).toContain('Stream consumer is too slow');
  expect(streams.size).toBe(0);
});

test('ownStream closes an already-aborted request without registering it', () => {
  const controller = new AbortController();

  controller.abort();

  const request = new Request('http://127.0.0.1/events', { signal: controller.signal });
  const streams = new Set<() => void>();
  let ended = 0;
  let finished = 0;

  const stream = ownStream(
    request,
    {
      streams,
      authorized: async () => true,
      finish: () => {
        finished += 1;
      },
      heartbeat: 5,
    },
    () => {
      ended += 1;
    },
  );

  expect(stream.closed()).toBe(true);
  expect(streams.size).toBe(0);
  expect(finished).toBe(1);
  expect(ended).toBe(1);
});
