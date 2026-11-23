import { afterAll, expect, test } from 'bun:test';

import type { Ticket, TicketService } from '@visor/shared/types';

import type { DevServer } from '@/server/browser/dev-servers';

import { createSites } from './sites';

const site = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: () => new Response('board') });

afterAll(() => site.stop(true));

const board: DevServer = {
  port: site.port ?? 0,
  url: `http://localhost:${site.port}/`,
  title: 'Board',
  command: 'bun',
};

const item = (services: TicketService[]) =>
  ({ key: 'PROJ-12', summary: 'Checkout keeps the cart', services }) as Ticket;

const fixture = (origin = 'http://127.0.0.1:3141', tickets: Ticket[] = []) => {
  let running = [board];

  const sites = createSites({
    devServers: async () => running,
    dashboard: async () => ({ tickets }),
    origin,
  });

  return { sites, stopAll: () => (running = []), signal: AbortSignal.timeout(5000) };
};

// A phone holds no session on the Visor that lists the site when it views it as a linked instance,
// or none the mirror's host would get: the address alone signs it in, once, and then the cookie does.
const openListed = async (address: string) => {
  const signIn = await fetch(address, { redirect: 'manual' });
  const cookie = signIn.headers.get('set-cookie')?.split(';')[0] ?? '';
  const page = await fetch(signIn.headers.get('location') ?? '', { headers: { cookie } });

  return { page, cookie };
};

test('a listed address opens its site with no other session, which serves it until it stops', async () => {
  const { sites, stopAll, signal } = fixture();

  const {
    sites: [listed],
  } = await sites.list(signal);

  const address = listed?.address ?? '';
  const { page, cookie } = await openListed(address);

  expect(await page.text()).toBe('board');
  expect((await fetch(address, { redirect: 'manual' })).status).toBe(401);

  const {
    sites: [again],
  } = await sites.list(signal);

  expect(again?.address).not.toBe(address);
  expect((await openListed(again?.address ?? '')).page.status).toBe(200);

  stopAll();
  await sites.list(signal);

  await expect(fetch(new URL(address).origin, { headers: { cookie } })).rejects.toThrow();
  sites.close();
});

test('an API a workspace runs is mirrored for its client to call, but not listed', async () => {
  const api = item([{ service: 'api', kind: 'api', origin: board.url }]);
  const { sites, signal } = fixture('http://127.0.0.1:3141', [api]);
  const { sites: listed, origins } = await sites.list(signal);

  expect(listed).toEqual([]);
  expect(Object.keys(origins).toSorted()).toEqual(
    [
      `http://127.0.0.1:${board.port}`,
      `http://[::1]:${board.port}`,
      `http://localhost:${board.port}`,
    ].toSorted(),
  );
  expect(new Set(Object.values(origins)).size).toBe(1);
  sites.close();
});

test("a proxy route to an API in a project's catalogue isn't listed", async () => {
  const asked: string[][] = [];

  const sites = createSites({
    devServers: async () => [{ ...board, service: 'chamber-api' }],
    dashboard: async () => ({ tickets: [], projects: [{ path: '/src/chambers' }] }),
    origin: 'http://127.0.0.1:3141',
    serviceKinds: async (repos) => {
      asked.push([...repos]);

      return new Map([['chamber-api', 'api']]);
    },
  });

  const signal = AbortSignal.timeout(5000);

  expect((await sites.list(signal)).sites).toEqual([]);
  expect(asked[0]).toEqual(['/src/chambers']);
  sites.close();
});

test("Visor's own port is never a site", async () => {
  const { sites, signal } = fixture(`http://127.0.0.1:${site.port}`);

  expect(await sites.list(signal)).toEqual({ sites: [], origins: {} });
  sites.close();
});

test('the phone opens sites where it reaches Visor, its LAN name when sharing is on', async () => {
  const lan = { address: '127.0.0.1', hostname: 'localhost' };

  const sites = createSites({
    devServers: async () => [board],
    dashboard: async () => ({ tickets: [] }),
    origin: 'http://127.0.0.1:3141',
    lan: () => lan,
  });

  const {
    sites: [listed],
  } = await sites.list(AbortSignal.timeout(5000));

  expect(new URL(listed?.address ?? '').hostname).toBe('localhost');
  sites.close();
});

// A client and the API it calls on an origin of its own, which lets in only the client's origin, with
// credentials, and signs in with a cookie of its own.
const client = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: () => new Response('client') });
const clientOrigin = `http://localhost:${client.port}`;

const cors = (request: Request): Record<string, string> =>
  request.headers.get('origin') === clientOrigin
    ? {
        'Access-Control-Allow-Origin': clientOrigin,
        'Access-Control-Allow-Credentials': 'true',
        Vary: 'Origin',
      }
    : {};

const chamberApi = Bun.serve({
  hostname: '127.0.0.1',
  port: 0,
  fetch: (request) => {
    const { pathname } = new URL(request.url);
    const headers = cors(request);

    if (request.method === 'OPTIONS')
      return new Response(null, {
        status: 204,
        headers: { ...headers, 'Access-Control-Allow-Headers': 'content-type' },
      });

    if (pathname === '/login')
      return new Response(null, {
        status: 204,
        headers: { ...headers, 'Set-Cookie': 'chamber-session=chell; Path=/; HttpOnly' },
      });

    if (pathname === '/home')
      return new Response(null, { status: 303, headers: { Location: `${clientOrigin}/board` } });

    if (pathname === '/open')
      return Response.json({ open: true }, { headers: { 'Access-Control-Allow-Origin': '*' } });

    return (request.headers.get('cookie') ?? '').includes('chamber-session=chell')
      ? Response.json({ subject: 'chell' }, { headers })
      : new Response(null, { status: 401, headers });
  },
});

const apiOrigin = `http://chamber-api.localhost:${chamberApi.port}`;

afterAll(() => Promise.all([client.stop(true), chamberApi.stop(true)]));

test('a client calls its API on another origin through the mirrors, signed in once', async () => {
  const sites = createSites({
    devServers: async () => [
      { port: client.port ?? 0, url: `${clientOrigin}/`, title: 'Client', command: 'bun' },
      { port: chamberApi.port ?? 0, url: `${apiOrigin}/`, title: 'API', command: 'bun' },
    ],
    dashboard: async () => ({
      tickets: [item([{ service: 'api', kind: 'api', origin: `${apiOrigin}/` }])],
    }),
    origin: 'http://127.0.0.1:3141',
  });

  const { sites: listed, origins } = await sites.list(AbortSignal.timeout(5000));
  const clientMirror = origins[clientOrigin] ?? '';
  const apiMirror = origins[apiOrigin] ?? '';

  expect(listed.map(({ title }) => title)).toEqual(['Client']);
  expect(origins[`http://127.0.0.1:${client.port}`]).toBe(clientMirror);
  expect(apiMirror).not.toBe(clientMirror);

  const { cookie } = await openListed(listed[0]?.address ?? '');
  const fromClient = { origin: clientMirror, cookie };

  const preflight = await fetch(`${apiMirror}/login`, {
    method: 'OPTIONS',
    headers: {
      origin: clientMirror,
      'access-control-request-method': 'POST',
      'access-control-request-headers': 'content-type',
    },
  });

  expect(preflight.status).toBe(204);
  expect(preflight.headers.get('access-control-allow-origin')).toBe(clientMirror);
  expect(preflight.headers.get('access-control-allow-credentials')).toBe('true');

  const login = await fetch(`${apiMirror}/login`, {
    method: 'POST',
    headers: { ...fromClient, 'content-type': 'application/json' },
    body: '{}',
  });

  expect(login.headers.get('access-control-allow-origin')).toBe(clientMirror);

  const session = login.headers.getSetCookie()[0]?.split(';')[0] ?? '';

  const me = await fetch(`${apiMirror}/me`, {
    headers: { ...fromClient, cookie: `${cookie}; ${session}` },
  });

  expect(await me.json()).toEqual({ subject: 'chell' });
  expect(me.headers.get('access-control-allow-origin')).toBe(clientMirror);
  expect((await fetch(`${apiMirror}/me`, { headers: fromClient })).status).toBe(401);

  const open = await fetch(`${apiMirror}/open`, { headers: fromClient });

  expect(open.headers.get('access-control-allow-origin')).toBe(clientMirror);
  expect(open.headers.get('access-control-allow-credentials')).toBe('true');
  expect(open.headers.get('vary')).toBe('Origin');

  const home = await fetch(`${apiMirror}/home`, { redirect: 'manual', headers: { cookie } });

  expect(home.headers.get('location')).toBe(`${clientMirror}/board`);
  sites.close();
});

test("a page from anywhere else can't use the mirrors' session", async () => {
  const { sites, signal } = fixture();

  const {
    sites: [listed],
  } = await sites.list(signal);

  const mirror = new URL(listed?.address ?? '').origin;
  const { cookie } = await openListed(listed?.address ?? '');

  expect(cookie).not.toBe('');

  const preflight = await fetch(mirror, {
    method: 'OPTIONS',
    headers: { origin: 'https://example.com', 'access-control-request-method': 'POST' },
  });

  // SameSite=Lax keeps the cookie off another site's calls, so they arrive with none.
  expect(preflight.status).toBe(401);
  expect((await fetch(mirror, { headers: { origin: 'https://example.com' } })).status).toBe(401);
  sites.close();
});
