import { afterAll, expect, test } from 'bun:test';

import { openMirror, type SiteHost } from './mirror';

type Seen = { url: string; method: string; headers: Headers; body: string };

const seen: Seen[] = [];

// The dev server echoes what it got, signs in with cookies, redirects absolutely and talks live reload.
const site = Bun.serve<undefined>({
  hostname: '127.0.0.1',
  port: 0,
  fetch: async (request, bun) => {
    if (
      bun.upgrade(request, { data: undefined, headers: { 'Sec-WebSocket-Protocol': 'vite-hmr' } })
    )
      return undefined;

    seen.push({
      url: request.url,
      method: request.method,
      headers: request.headers,
      body: await request.text(),
    });

    return new Response('ok', {
      status: 303,
      headers: [
        ['location', `${new URL(request.url).origin}/board?tab=1`],
        ['set-cookie', 'session=chell; Domain=localhost; Path=/; HttpOnly'],
        ['set-cookie', 'visor.session_token=forged; Path=/'],
        ['set-cookie', '__Secure-visor.session_token=forged; Path=/; Secure'],
      ],
    });
  },
  websocket: {
    message: (socket, message) => {
      socket.send(`echo ${String(message)}`);
    },
  },
});

const HERE: SiteHost = { address: '127.0.0.1', hostname: '127.0.0.1' };
const localUrl = `http://localhost:${site.port}/`;

const signedIn = async (headers: Headers) =>
  (headers.get('cookie') ?? '').includes('visor.session_token=');

const mirror = openMirror(HERE, { port: site.port ?? 0, localUrl }, signedIn);
const origin = new URL(mirror.url).origin;
const SESSION = 'visor.session_token=owner';

afterAll(async () => {
  mirror.stop();
  await site.stop(true);
});

const open = (path: string, init: RequestInit = {}) =>
  fetch(`${origin}${path}`, {
    redirect: 'manual',
    ...init,
    headers: { cookie: SESSION, ...init.headers },
  });

test("on this computer a mirror never takes the dev server's own port", () => {
  expect(new URL(mirror.url).port).not.toBe(String(site.port));
});

test("a device without the owner's session is refused, and the site never hears of it", async () => {
  seen.length = 0;

  const response = await fetch(`${origin}/`, { headers: { cookie: 'theme=dark' } });

  expect(response.status).toBe(401);
  expect(seen).toEqual([]);
});

test("a request reaches the site with its own cookies and headers, and none of Visor's", async () => {
  seen.length = 0;

  await open('/orders?page=2', {
    headers: {
      cookie: `${SESSION}; theme=dark; __Secure-visor.session_token=owner`,
      'user-agent': 'Desktop Safari',
      authorization: 'Bearer site-token',
    },
  });

  const [request] = seen;

  expect(request?.url).toBe(`${localUrl}orders?page=2`);
  expect(request?.headers.get('host')).toBe(`localhost:${site.port}`);
  expect(request?.headers.get('cookie')).toBe('theme=dark');
  expect(request?.headers.get('user-agent')).toBe('Desktop Safari');
  expect(request?.headers.get('authorization')).toBe('Bearer site-token');
});

test('a form post keeps its body and reads as from the site itself', async () => {
  seen.length = 0;

  await open('/login', {
    method: 'POST',
    body: 'subject=chell',
    headers: { origin, referer: `${origin}/login` },
  });

  expect(seen[0]).toMatchObject({ method: 'POST', body: 'subject=chell' });
  expect(seen[0]?.headers.get('origin')).toBe(`http://localhost:${site.port}`);
  expect(seen[0]?.headers.get('referer')).toBe(`${localUrl}login`);
});

test("the site's redirects stay on the mirror, and it can't set Visor's cookies", async () => {
  const response = await open('/');

  expect(response.headers.get('location')).toBe(`${origin}/board?tab=1`);
  expect(response.headers.getSetCookie()).toEqual(['session=chell; Path=/; HttpOnly']);
});

test('live reload carries both ways, with the protocol the page asked for', async () => {
  const socket = new WebSocket(origin.replace(/^http/, 'ws'), {
    headers: { cookie: SESSION },
    protocols: ['vite-hmr'],
  } as unknown as string[]);

  const reply = new Promise<string>((resolve) => {
    socket.addEventListener('message', (event) => resolve(String(event.data)));
  });

  socket.addEventListener('open', () => socket.send('ping'));

  expect(await reply).toBe('echo ping');
  expect(socket.protocol).toBe('vite-hmr');
  socket.close();
});
