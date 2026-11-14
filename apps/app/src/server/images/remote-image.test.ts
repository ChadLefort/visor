import { afterEach, expect, test } from 'bun:test';

import { fetchImage } from './remote-image';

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
