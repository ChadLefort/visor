import { afterEach, expect, test } from 'bun:test';

import { fetchImage, fetchPageIcon } from './remote-image';

const realFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = realFetch;
});

const serve = (body: ReadableStream<Uint8Array>) => {
  globalThis.fetch = Object.assign(
    async () => new Response(body, { headers: { 'content-type': 'image/png' } }),
    { preconnect: realFetch.preconnect },
  );
};

test('a small image comes back whole', async () => {
  serve(new Blob([new Uint8Array(1024)]).stream());

  const image = await fetchImage('https://example.test/icon.png', new AbortController().signal);

  expect(image?.type).toBe('image/png');
  expect(image?.bytes.byteLength).toBe(1024);
});

test('a huge image is cancelled once it passes the limit', async () => {
  let sent = 0;
  let cancelled = false;

  serve(
    new ReadableStream<Uint8Array>({
      pull: (controller) => {
        sent += 64 * 1024;
        controller.enqueue(new Uint8Array(64 * 1024));
      },
      cancel: () => {
        cancelled = true;
      },
    }),
  );

  const image = await fetchImage('https://example.test/huge.png', new AbortController().signal);

  expect(image).toBeUndefined();
  expect(cancelled).toBe(true);
  expect(sent).toBeLessThan(1024 * 1024);
});

const PNG = { 'content-type': 'image/png' };

const serveAll = (answers: Record<string, () => Response>) => {
  const asked: string[] = [];

  globalThis.fetch = Object.assign(
    async (input: string | URL | Request) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;

      asked.push(url);

      return answers[url]?.() ?? new Response(null, { status: 404 });
    },
    { preconnect: realFetch.preconnect },
  );

  return asked;
};

const resolve = async (hostname: string) =>
  ({ 'cdn.example': ['93.184.216.34'], 'rebound.example': ['127.0.0.1'] })[hostname] ?? [];

const signal = () => new AbortController().signal;

test("a page's icon loads from its own origin, even on this computer", async () => {
  const asked = serveAll({
    'http://127.0.0.1:5173/icon.png': () => new Response('x', { headers: PNG }),
  });

  expect(
    await fetchPageIcon(
      'http://127.0.0.1:5173/icon.png',
      'http://127.0.0.1:5173/',
      signal(),
      resolve,
    ),
  ).toBeDefined();
  expect(asked).toEqual(['http://127.0.0.1:5173/icon.png']);
});

test("a page can't name an icon on this computer or the LAN, by address or by name", async () => {
  const asked = serveAll({});

  for (const icon of [
    'http://127.0.0.1:3141/api/dashboard',
    'http://192.168.1.20/',
    'http://rebound.example/icon.png',
    'http://unresolved.example/icon.png',
    'file:///etc/hosts',
  ]) {
    expect(await fetchPageIcon(icon, 'https://site.example/', signal(), resolve)).toBeUndefined();
  }

  expect(asked).toEqual([]);
});

test('a public icon loads, but a redirect from it to a private address is not followed', async () => {
  const asked = serveAll({
    'https://cdn.example/icon.png': () => new Response('x', { headers: PNG }),
    'https://cdn.example/moved.png': () =>
      new Response(null, { status: 302, headers: { location: 'http://10.0.0.1/admin' } }),
  });

  expect(
    await fetchPageIcon('https://cdn.example/icon.png', 'https://site.example/', signal(), resolve),
  ).toBeDefined();
  expect(
    await fetchPageIcon(
      'https://cdn.example/moved.png',
      'https://site.example/',
      signal(),
      resolve,
    ),
  ).toBeUndefined();
  expect(asked).toEqual(['https://cdn.example/icon.png', 'https://cdn.example/moved.png']);
});
