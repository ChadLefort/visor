import { afterAll, afterEach, expect, it } from 'bun:test';

import { forwardOnLan } from './lan-forward';

const seen: Request[] = [];
const release = Promise.withResolvers<void>();

const demo = Bun.serve({
  hostname: '127.0.0.1',
  port: 0,
  fetch: async (request) => {
    seen.push(request);

    if (new URL(request.url).pathname === '/stream') {
      return new Response(
        new ReadableStream({
          async start(controller) {
            controller.enqueue(new TextEncoder().encode('first'));
            await release.promise;
            controller.close();
          },
        }),
      );
    }

    return Response.json({ body: await request.text() }, { status: 201 });
  },
});

// Another server on this Mac, which nothing through the gate may reach.
const other: Request[] = [];

const elsewhere = Bun.serve({
  hostname: '127.0.0.1',
  port: 0,
  fetch: (request) => {
    other.push(request);

    return new Response('elsewhere');
  },
});

const gate = forwardOnLan(demo.url.origin, '127.0.0.1');
const [name, secret] = gate.header.split(': ');

afterEach(() => {
  seen.length = 0;
  other.length = 0;
});

afterAll(async () => {
  await gate.stop();
  await demo.stop(true);
  await elsewhere.stop(true);
});

// The request line as sent, since fetch would tidy a target like `//host/` before it left.
const raw = async (target: string) => {
  const { hostname, port } = new URL(gate.origin);
  const reply = Promise.withResolvers<string>();
  let text = '';

  const socket = await Bun.connect({
    hostname,
    port: Number(port),
    socket: {
      data: (_socket, chunk) => {
        text += chunk.toString();
      },
      close: () => reply.resolve(text),
      error: (_socket, error) => reply.reject(error),
    },
  });

  socket.write(
    `GET ${target} HTTP/1.1\r\nHost: ${hostname}:${port}\r\n${name}: ${secret}\r\nConnection: close\r\n\r\n`,
  );

  return reply.promise;
};

it('turns away a request without the run secret before it reaches the demo', async () => {
  const wrong = await fetch(`${gate.origin}/api/terminals`, { headers: { [name]: 'guess' } });
  const none = await fetch(`${gate.origin}/api/terminals`);

  expect([wrong.status, none.status]).toEqual([403, 403]);
  expect(seen).toEqual([]);
});

it('forwards a request with the secret as one to the demo itself, without the secret', async () => {
  const response = await fetch(`${gate.origin}/api/chats?page=2`, {
    method: 'POST',
    headers: { [name]: secret, origin: gate.origin },
    body: 'hello',
  });

  expect(response.status).toBe(201);
  expect(await response.json()).toEqual({ body: 'hello' });

  const [request] = seen;

  expect(request.url).toBe(`${demo.url.origin}/api/chats?page=2`);
  expect(request.headers.get('host')).toBe(demo.url.host);
  expect(request.headers.get('origin')).toBe(demo.url.origin);
  expect(request.headers.has(name)).toBe(false);
});

it('passes a stream through as it arrives', async () => {
  const response = await fetch(`${gate.origin}/stream`, { headers: { [name]: secret } });
  const reader = response.body?.getReader();

  expect(new TextDecoder().decode((await reader?.read())?.value)).toBe('first');

  release.resolve();

  expect((await reader?.read())?.done).toBe(true);
});

it.each([
  (host: string) => `//${host}/json`,
  (host: string) => `/\\${host}/json`,
  (host: string) => `/%2F${host}/json`,
  (host: string) => `/%5C${host}/json`,
  (host: string) => `http://${host}/json`,
  (host: string) => `//${host}%2Fjson`,
])('sends every request to the demo, whatever host its target names (%#)', async (target) => {
  const response = await raw(target(elsewhere.url.host));

  expect(response).toStartWith('HTTP/1.1 ');
  expect(other).toEqual([]);

  for (const request of seen) expect(new URL(request.url).host).toBe(demo.url.host);
});
