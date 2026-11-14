import { expect, mock, test } from 'bun:test';

import { iconAddress, listeningPorts, pageTitle, proxyDashboard } from './dev-servers';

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
