import { expect, mock, test } from 'bun:test';

import { fetchGithubImage } from './images';

const SOURCE = 'https://github.com/user-attachments/assets/12345678-1234-1234-1234-123456789abc';
const CDN = 'https://private-user-images.githubusercontent.com/123/456-screen.png?jwt=fixture';
const signal = () => new AbortController().signal;

const png = () =>
  new Response(new Uint8Array([1, 2, 3]), { headers: { 'content-type': 'image/png' } });

test('reads a public image, validating each redirect without sending credentials', async () => {
  const run = mock(async (url: string, options: RequestInit) => {
    expect(options.redirect).toBe('manual');
    expect(options.credentials).toBe('omit');
    expect(new Headers(options.headers).get('authorization')).toBeNull();
    expect(new Headers(options.headers).get('cookie')).toBeNull();
    expect(new Headers(options.headers).get('referer')).toBeNull();
    expect(options.signal).toBeInstanceOf(AbortSignal);

    return url === SOURCE ? Response.redirect(CDN, 302) : png();
  });

  const image = await fetchGithubImage(SOURCE, signal(), run);

  expect(image?.type).toBe('image/png');
  expect(image?.bytes.byteLength).toBe(3);
  expect(run.mock.calls.map(([url]) => url)).toEqual([SOURCE, CDN]);
});

test('never fetches rejected sources or follows redirects outside attachment hosts', async () => {
  const run = mock(async () => png());

  expect(await fetchGithubImage('http://127.0.0.1/private.png', signal(), run)).toBeUndefined();
  expect(run).not.toHaveBeenCalled();

  for (const target of [
    'http://127.0.0.1/secret',
    'https://evil.test/track.png',
    'https://github.com/login',
    'https://owner:secret@user-images.githubusercontent.com/123/456.png',
    'https://user-images.githubusercontent.com/123/file.svg',
  ]) {
    const redirect = mock(async () => Response.redirect(target, 302));

    expect(await fetchGithubImage(SOURCE, signal(), redirect)).toBeUndefined();
    expect(redirect).toHaveBeenCalledTimes(1);
  }
});

test('stops redirect loops and cancels redirected bodies', async () => {
  let cancelled = 0;

  const run = mock(
    async () =>
      new Response(
        new ReadableStream({
          cancel: () => {
            cancelled++;
          },
        }),
        { status: 302, headers: { location: SOURCE } },
      ),
  );

  expect(await fetchGithubImage(SOURCE, signal(), run)).toBeUndefined();
  expect(run).toHaveBeenCalledTimes(6);
  expect(cancelled).toBe(6);
});

test('rejects private, expired, non-raster and failed responses without leaking details', async () => {
  for (const response of [
    new Response('private', { status: 404 }),
    new Response('<html>Sign in</html>', { headers: { 'content-type': 'text/html' } }),
    new Response('<svg/>', { headers: { 'content-type': 'image/svg+xml' } }),
    new Response('fake png'),
    new Response(null, { status: 302 }),
    new Response('bad', { status: 500, headers: { 'content-type': 'image/png' } }),
  ]) {
    expect(await fetchGithubImage(SOURCE, signal(), async () => response)).toBeUndefined();
  }

  expect(
    await fetchGithubImage(SOURCE, signal(), async () => {
      throw new Error('upstream secret');
    }),
  ).toBeUndefined();
});

test('rejects oversized declared and streamed bodies and cancels the download', async () => {
  for (const declared of [false, true]) {
    let cancelled = false;
    let sent = 0;

    const body = new ReadableStream<Uint8Array>({
      pull: (controller) => {
        sent += 1024 * 1024;
        controller.enqueue(new Uint8Array(1024 * 1024));
      },
      cancel: () => {
        cancelled = true;
      },
    });

    const response = new Response(body, {
      headers: {
        'content-type': 'image/png',
        ...(declared ? { 'content-length': String(11 * 1024 * 1024) } : {}),
      },
    });

    expect(await fetchGithubImage(SOURCE, signal(), async () => response)).toBeUndefined();
    expect(cancelled).toBe(true);
    expect(sent).toBeLessThanOrEqual(12 * 1024 * 1024);
  }
});

test('propagates owner cancellation to the upstream request', async () => {
  const controller = new AbortController();

  const run = mock(async (_url: string, options: RequestInit) => {
    controller.abort();
    expect(options.signal?.aborted).toBe(true);
    throw new Error('cancelled');
  });

  expect(await fetchGithubImage(SOURCE, controller.signal, run)).toBeUndefined();
});
