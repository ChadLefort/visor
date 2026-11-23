import { afterAll, expect, test } from 'bun:test';

import { SITE_REQUEST_HEADER } from '@visor/shared/sites';
import { Hono } from 'hono';

import { type ApiEnv, apiHeaders } from '@/lib/http/middleware.server';

import { createSiteRoutes } from './route';
import { createSites } from './sites';

type Seen = { url: string; method: string; headers: Headers; body: string };

const seen: Seen[] = [];

// The site echoes what it got, signs in with a cookie for its own name, and redirects absolutely.
const site = Bun.serve({
  hostname: '127.0.0.1',
  port: 0,
  fetch: async (request) => {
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
      ],
    });
  },
});

afterAll(() => site.stop(true));

const url = `http://localhost:${site.port}/`;
const id = `localhost-${site.port}`;

const routes = (origin = 'http://127.0.0.1:3141') =>
  createSiteRoutes(
    createSites(
      async () => [{ port: site.port ?? 0, url, title: 'Board', command: 'bun' }],
      async () => ({ tickets: [] }),
      origin,
    ),
  );

const open = (
  path: string,
  init: RequestInit = {},
  app: Pick<Hono<ApiEnv>, 'request'> = routes(),
) =>
  app.request(`/sites/${id}/proxy${path}`, {
    ...init,
    headers: { [SITE_REQUEST_HEADER]: '1', ...init.headers },
  });

test('lists the running site with its way in through Visor', async () => {
  const { sites } = await (await routes().request('/sites')).json();

  expect(sites).toMatchObject([{ id, open: { kind: 'proxied', path: `/api/sites/${id}/proxy` } }]);
});

test("Visor's own port is never a site", async () => {
  const app = routes(`http://127.0.0.1:${site.port}`);

  expect((await (await app.request('/sites')).json()).sites).toEqual([]);
  expect((await open('/', {}, app)).status).toBe(404);
});

test('a page load without the app header, as a browser would send it, is refused', async () => {
  const response = await routes().request(`/sites/${id}/proxy/`);

  expect(response.status).toBe(403);
});

test("a request reaches the site with its own cookies and headers, and none of Visor's", async () => {
  seen.length = 0;

  await open('/orders?page=2', {
    headers: {
      cookie: 'visor.session_token=secret; theme=dark; __Secure-visor.session_token=secret',
      'user-agent': 'Desktop Safari',
      authorization: 'Bearer site-token',
      'x-visor-client': 'proof 10.0.0.2',
    },
  });

  const [request] = seen;

  expect(request?.url).toBe(`${url}orders?page=2`);
  expect(request?.headers.get('cookie')).toBe('theme=dark');
  expect(request?.headers.get('user-agent')).toBe('Desktop Safari');
  expect(request?.headers.get('authorization')).toBe('Bearer site-token');
  expect(request?.headers.has('x-visor-client')).toBe(false);
  expect(request?.headers.has(SITE_REQUEST_HEADER)).toBe(false);
});

test('a form post keeps its body and names the site as its origin', async () => {
  seen.length = 0;

  await open('/login', {
    method: 'POST',
    body: 'subject=chell',
    headers: {
      origin: 'https://visor.example.com',
      'content-type': 'application/x-www-form-urlencoded',
    },
  });

  expect(seen[0]).toMatchObject({ method: 'POST', body: 'subject=chell' });
  expect(seen[0]?.headers.get('origin')).toBe(`http://localhost:${site.port}`);
});

test("a site's page keeps its own headers, without Visor's policy for its own pages", async () => {
  const app = new Hono<ApiEnv>().use(apiHeaders).route('/', routes());

  const page = await open('/', {}, app);
  const list = await app.request('/sites');

  expect(page.headers.has('content-security-policy')).toBe(false);
  expect(list.headers.has('content-security-policy')).toBe(true);
});

test("the site's redirects and cookies stay on the site the phone shows", async () => {
  const response = await open('/');

  expect(response.headers.get('location')).toBe('/board?tab=1');
  expect(response.headers.getSetCookie()).toEqual(['session=chell; Path=/; HttpOnly']);
});

test('a site that stopped answers as not running rather than reaching something else', async () => {
  const app = createSiteRoutes(
    createSites(
      async () => [],
      async () => ({ tickets: [] }),
      'http://127.0.0.1:3141',
    ),
  );

  expect((await open('/', {}, app)).status).toBe(404);
});
