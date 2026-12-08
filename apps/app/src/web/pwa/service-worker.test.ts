import { expect, it, mock } from 'bun:test';
import { runInNewContext } from 'node:vm';

import { serviceWorker } from './documents';
import { offlineCsp, offlineHtml } from './offline-page';

const origin = 'https://visor.example';

type FetchEventFixture = {
  request: { url: string; method: string; mode: string };
  respondWith: (result: Promise<Response>) => void;
};

const worker = (fetch: (request: unknown, options?: RequestInit) => Promise<Response>) => {
  let listener: ((event: FetchEventFixture) => void) | undefined;

  runInNewContext(serviceWorker, {
    self: {
      location: { origin },
      addEventListener: (name: string, callback: (event: FetchEventFixture) => void) => {
        if (name === 'fetch') listener = callback;
      },
    },
    fetch,
    URL,
    Response,
    AbortController,
    setTimeout,
    clearTimeout,
  });

  return (path: string, mode = 'navigate', method = 'GET') => {
    let result: Promise<Response> | undefined;

    listener?.({
      request: { url: new URL(path, origin).href, mode, method },
      respondWith: (value) => {
        result = value;
      },
    });

    return result;
  };
};

it('never intercepts API, auth, mutation, subresource or external-origin requests', () => {
  const fetch = mock(() => Promise.reject(new Error('offline')));
  const dispatch = worker(fetch);

  for (const path of [
    '/api',
    '/api/tickets',
    '/api/auth/session',
    '/auth',
    '/auth/sign-in',
    'https://foreign.example/',
  ]) {
    expect(dispatch(path)).toBeUndefined();
  }

  expect(dispatch('/', 'cors')).toBeUndefined();
  expect(dispatch('/', 'navigate', 'POST')).toBeUndefined();
  expect(fetch).not.toHaveBeenCalled();
  expect(serviceWorker).not.toMatch(/caches\.|cache\.put|indexedDB|skipWaiting|clients\.claim/);
});

it('uses network-only navigation, preserves server failures, and falls back without personal data', async () => {
  const online = new Response('current server response', { status: 401 });
  const fetch = mock((_request: unknown, _options?: RequestInit) => Promise.resolve(online));

  expect(await worker(fetch)('/')).toBe(online);
  expect(fetch.mock.calls[0]?.[1]).toMatchObject({
    cache: 'no-store',
    signal: expect.any(AbortSignal),
  });

  const offline = await worker(mock(() => Promise.reject(new Error('offline'))))(
    '/?ticket=private',
  );

  expect(offline?.status).toBe(503);
  expect(offline?.headers.get('cache-control')).toBe('no-store');
  expect(offline?.headers.get('content-security-policy')).toBe(offlineCsp);
  expect(await offline?.text()).toBe(offlineHtml);

  for (const status of [502, 503, 504]) {
    const proxied = await worker(
      mock(() => Promise.resolve(new Response('Bad Gateway', { status }))),
    )('/');

    expect(await proxied?.text()).toBe(offlineHtml);
  }
});

it('shows recovery when a navigation connects but never answers', async () => {
  let listener: ((event: FetchEventFixture) => void) | undefined;
  let expire = () => {};
  let cleared = false;

  runInNewContext(serviceWorker, {
    self: {
      location: { origin },
      addEventListener: (name: string, callback: typeof listener) => {
        if (name === 'fetch') listener = callback;
      },
    },
    URL,
    Response,
    AbortController,
    fetch: (_request: unknown, options: RequestInit) =>
      new Promise((_resolve, reject) => {
        options.signal?.addEventListener('abort', () => reject(new Error('Timed out')));
      }),
    setTimeout: (callback: () => void, ms: number) => {
      expect(ms).toBe(8000);
      expire = callback;

      return 1;
    },
    clearTimeout: () => {
      cleared = true;
    },
  });
  let result: Promise<Response> | undefined;

  listener?.({
    request: { url: origin + '/chat/a', method: 'GET', mode: 'navigate' },
    respondWith: (response) => {
      result = response;
    },
  });
  expire();
  expect(await (await result)?.text()).toBe(offlineHtml);
  expect(cleared).toBe(true);
});
