import { expect, test } from 'bun:test';

import { iconAddress, isVisor, pageTitle } from './served-page';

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

// Another Visor, like an agent's demo, answers its page titled Visor and Visor's own app manifest.
const visorLike = (manifest: Response) =>
  isVisor({ url: 'http://localhost:3000/', title: 'Visor' }, async (path) =>
    path === '/manifest.webmanifest' ? manifest : new Response('Not found', { status: 404 }),
  );

test('tells another Visor by its manifest, not its title alone', async () => {
  expect(
    await visorLike(Response.json({ name: 'Visor', short_name: 'Visor', start_url: '/' })),
  ).toBe(true);
  expect(await visorLike(new Response('Not found', { status: 404 }))).toBe(false);
  expect(await visorLike(Response.json({ name: 'Aperture Science' }))).toBe(false);
});
