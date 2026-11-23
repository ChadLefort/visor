import { expect, mock, test } from 'bun:test';

import {
  iconAddress,
  listeningPorts,
  pageTitle,
  probePort,
  probeRoute,
  proxyDashboard,
  proxyRoutes,
} from './dev-servers';

test('reads local listening ports from lsof, skipping Visor’s own and other addresses', () => {
  const output = [
    'p100',
    'cnode',
    'n127.0.0.1:5173',
    'n[::1]:5173',
    'p200',
    'cbun',
    'n*:3141',
    'n*:4000',
    'p300',
    'cpostgres',
    'n10.0.1.5:5432',
    'p400',
    'claunchd',
    'n*:22',
    'p500',
    'cControlCenter',
    'n*:5000',
    'p600',
    'cmata',
    'n127.0.0.1:49182',
  ].join('\n');

  expect(listeningPorts(output)).toEqual([
    { port: 5173, command: 'node', host: '127.0.0.1' },
    { port: 4000, command: 'bun', host: '127.0.0.1' },
  ]);
  expect(listeningPorts('p1\ncnode\nn[::1]:5173')).toEqual([
    { port: 5173, command: 'node', host: '[::1]' },
  ]);
});

test('takes a page title, decoding entities', () => {
  expect(pageTitle('<html><head><title> Visor &amp; friends </title></head></html>')).toBe(
    'Visor & friends',
  );
  expect(pageTitle('<p>No title</p>')).toBe('');
  expect(
    pageTitle(
      '<head data-x="a > b"><title>Caf&eacute; &mdash; &#x27;dev&#39; &lt;3</title></head><svg><title>Logo</title></svg>',
    ),
  ).toBe("Café — 'dev' <3");
});

test('finds a page’s icon, falling back to the one browsers assume', () => {
  const page = 'http://localhost:3000/';

  expect(
    iconAddress('<link rel="stylesheet" href="/a.css"><link href=/logo.svg rel=icon>', page),
  ).toBe('http://localhost:3000/logo.svg');
  expect(
    iconAddress(`<link rel='shortcut icon' href='https://cdn.test/i.png?a=1&amp;b=2'>`, page),
  ).toBe('https://cdn.test/i.png?a=1&b=2');
  expect(iconAddress('<title>No icon</title>', page)).toBe('http://localhost:3000/favicon.ico');
  expect(
    iconAddress('<link title="a > b" rel="icon" href="/i.png?x=&lt;1&gt;&ampb=2">', page),
  ).toBe('http://localhost:3000/i.png?x=%3C1%3E&ampb=2');
  expect(
    iconAddress(
      '<link rel="icon" href="/16.png" sizes="16x16"><link rel="icon" href="/196.png" sizes="196x196"><link rel="apple-touch-icon" href="/apple.png">',
      page,
    ),
  ).toBe('http://localhost:3000/196.png');
  expect(
    iconAddress(
      '<link rel="icon" href="/196.png" sizes="196x196"><link rel="icon" href="/logo.svg">',
      page,
    ),
  ).toBe('http://localhost:3000/logo.svg');
});

test('lists the proxy dashboard while the managed proxy answers on port 80', async () => {
  const request = mock(
    async (_url: string, _init: RequestInit) => new Response('<title>Traefik</title>'),
  );

  const signal = new AbortController().signal;

  expect(await proxyDashboard(signal, request)).toEqual({
    port: 80,
    url: 'http://proxy.visor.localhost/dashboard/',
    title: 'Proxy dashboard',
    command: 'traefik',
  });

  const [url, init] = request.mock.calls[0] ?? [];

  expect(url).toBe('http://127.0.0.1/dashboard/');
  expect(new Headers(init?.headers).get('host')).toBe('proxy.visor.localhost');

  // Traefik without this router, another server on port 80, or nothing there at all.
  request.mockResolvedValueOnce(new Response('404 page not found', { status: 404 }));
  expect(await proxyDashboard(signal, request)).toBeUndefined();
  request.mockRejectedValueOnce(new TypeError('Unable to connect'));
  expect(await proxyDashboard(signal, request)).toBeUndefined();
});

test('reads the names the proxy routes to workspaces, with the local port behind each', () => {
  const router = (rule: string, service: string, status = 'enabled') => ({
    entryPoints: ['web'],
    rule,
    service,
    status,
  });

  const upstream = (url: string) => ({ loadBalancer: { servers: [{ url }] }, status: 'enabled' });

  // Trimmed from a running proxy's `/api/rawdata`: file routes for host processes, a container's
  // route from the Docker provider, and the dashboard.
  const data = {
    routers: {
      'aaaa-teacher-client@file': router(
        'Host(`proj-2.app.shop.localhost`)',
        'aaaa-teacher-client',
      ),
      'aaaa-teacher-api@file': router('Host(`proj-2.api.shop.localhost`)', 'aaaa-teacher-api'),
      'bbbb-web@docker': router('Host(`proj-1.web.shop.localhost`)', 'bbbb-web'),
      'dashboard@docker': router('Host(`proxy.visor.localhost`)', 'api@internal'),
      'off@file': router('Host(`proj-3.app.shop.localhost`)', 'off', 'disabled'),
      'paths@file': router('Host(`proj-4.app.shop.localhost`) && PathPrefix(`/v2`)', 'paths'),
      'again@file': router('Host(`proj-2.app.shop.localhost`)', 'aaaa-teacher-api'),
      'away@docker': router('Host(`shop.example.com`)', 'bbbb-web'),
    },
    services: {
      'aaaa-teacher-client@file': upstream('http://host.docker.internal:3001'),
      'aaaa-teacher-api@file': upstream('http://host.docker.internal:3000'),
      'bbbb-web@docker': upstream('http://172.18.0.4:5173'),
      'api@internal': { status: 'enabled' },
    },
  };

  expect(proxyRoutes(data)).toEqual([
    { host: 'proj-1.web.shop.localhost' },
    { host: 'proj-2.api.shop.localhost', port: 3000 },
    { host: 'proj-2.app.shop.localhost', port: 3001 },
  ]);
  expect(proxyRoutes({ routers: [] })).toEqual([]);
  expect(proxyRoutes('404 page not found')).toEqual([]);
});

test('leaves out a proxied name whose server is stopped', async () => {
  const request = mock(
    async (_url: string, _init: RequestInit) => new Response('Bad Gateway', { status: 502 }),
  );

  const signal = new AbortController().signal;
  const route = { host: 'proj-2.app.shop.localhost', port: 3001 };

  expect(await probeRoute(route, signal, request)).toBeUndefined();

  const [url, init] = request.mock.calls[0] ?? [];

  expect(url).toBe('http://127.0.0.1/');
  expect(new Headers(init?.headers).get('host')).toBe('proj-2.app.shop.localhost');

  request.mockRejectedValueOnce(new TypeError('Unable to connect'));
  expect(await probeRoute(route, signal, request)).toBeUndefined();
});

// Another Visor, like an agent's demo, answers its page titled Visor and Visor's own app manifest.
const visorAnswers = (manifest: Response) =>
  mock(async (url: string, _init: RequestInit) =>
    url.endsWith('/manifest.webmanifest')
      ? manifest
      : new Response('<title>Visor</title>', { headers: { 'content-type': 'text/html' } }),
  );

test('leaves out another Visor on a port or behind the proxy, by its manifest, not its title alone', async () => {
  const signal = new AbortController().signal;
  // Nothing listens here, so the page's icon doesn't load.
  const port = { port: 45_999, command: 'bun', host: '127.0.0.1' };
  const manifest = () => Response.json({ name: 'Visor', short_name: 'Visor', start_url: '/' });

  expect(await probePort(port, signal, visorAnswers(manifest()))).toBeUndefined();
  expect(
    await probeRoute({ host: 'visor.aperture.localhost' }, signal, visorAnswers(manifest())),
  ).toBeUndefined();

  // A site that only shares the name stays.
  const namesake = visorAnswers(new Response('Not found', { status: 404 }));

  expect(await probePort(port, signal, namesake)).toMatchObject({ port: 45_999, title: 'Visor' });
  expect(
    await probePort(port, signal, visorAnswers(Response.json({ name: 'Aperture Science' }))),
  ).toMatchObject({ title: 'Visor' });
});
