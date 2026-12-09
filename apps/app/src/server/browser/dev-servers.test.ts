import { expect, test } from 'bun:test';

import { iconAddress, listeningPorts, pageTitle, probePort, proxyRoutes } from './dev-servers';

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

// Another Visor, like an agent's demo, answers its page titled Visor and Visor's own app manifest.
const probeVisorLike = async (manifest: () => Response) => {
  const server = Bun.serve({
    port: 0,
    fetch: (request) =>
      new URL(request.url).pathname === '/manifest.webmanifest'
        ? manifest()
        : new Response('<title>Visor</title>', { headers: { 'content-type': 'text/html' } }),
  });

  try {
    return await probePort(
      { port: Number(server.url.port), command: 'bun', host: '127.0.0.1' },
      new AbortController().signal,
    );
  } finally {
    await server.stop(true);
  }
};

test('leaves out another Visor on a port by its manifest, not its title alone', async () => {
  expect(
    await probeVisorLike(() =>
      Response.json({ name: 'Visor', short_name: 'Visor', start_url: '/' }),
    ),
  ).toBeUndefined();
  expect(await probeVisorLike(() => new Response('Not found', { status: 404 }))).toMatchObject({
    title: 'Visor',
  });
  expect(await probeVisorLike(() => Response.json({ name: 'Aperture Science' }))).toMatchObject({
    title: 'Visor',
  });
});
