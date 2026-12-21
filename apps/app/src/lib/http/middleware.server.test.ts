import { expect, test } from 'bun:test';

import { Hono } from 'hono';

import { jsonVersions, signedInAfter } from './middleware.server';
import type { ApiEnv } from './middleware.server';

const routeSignedOutDuring = (lookup: () => Promise<boolean>) =>
  new Hono<ApiEnv>()
    .use('*', async (c, next) => {
      c.set('authorized', lookup);
      await next();
    })
    .get('/', signedInAfter('Sign in first.'), (c) => {
      c.header('x-secret', 'kept');

      return c.json({ secret: true });
    });

test('a sign-out during the work hides its answer', async () => {
  const response = await routeSignedOutDuring(async () => false).request('/');

  expect(response.status).toBe(401);
  expect(await response.json()).toEqual({ error: 'Sign in first.' });
  expect(response.headers.get('x-secret')).toBeNull();
});

test('a session lookup that fails after the work counts as signed out', async () => {
  const response = await routeSignedOutDuring(() => Promise.reject(new Error('gone'))).request('/');

  expect(response.status).toBe(401);
});

test('a session that lasts keeps the answer', async () => {
  const response = await routeSignedOutDuring(async () => true).request('/');

  expect(await response.json()).toEqual({ secret: true });
});

const versioned = (board: { lanes: string[] }) =>
  new Hono()
    .use(jsonVersions)
    .get('/board', (c) => c.json(board))
    .get(
      '/events',
      () =>
        new Response(new ReadableStream(), { headers: { 'Content-Type': 'text/event-stream' } }),
    )
    .get(
      '/file',
      () =>
        new Response(new ReadableStream(), {
          headers: { 'Content-Type': 'application/json', 'Content-Encoding': 'identity' },
        }),
    );

test('a JSON answer read again unchanged is a bodiless 304, and a changed one comes back whole', async () => {
  const board = { lanes: ['To Do', 'Done'] };
  const routes = versioned(board);
  const first = await routes.request('/board');
  const tag = first.headers.get('ETag') ?? '';

  expect(tag).not.toBe('');

  const again = await routes.request('/board', { headers: { 'If-None-Match': tag } });

  expect(again.status).toBe(304);
  expect(await again.text()).toBe('');

  board.lanes.push('QA');

  const changed = await routes.request('/board', { headers: { 'If-None-Match': tag } });

  expect(changed.status).toBe(200);
  expect(await changed.json()).toEqual({ lanes: ['To Do', 'Done', 'QA'] });
});

test('a stream is passed through without being read for a version', async () => {
  const response = await versioned({ lanes: [] }).request('/events');

  expect(response.headers.get('ETag')).toBeNull();
  await response.body?.cancel();
});

test('a JSON answer streamed as it is goes out unread and without a version', async () => {
  const response = await versioned({ lanes: [] }).request('/file');

  expect(response.headers.get('ETag')).toBeNull();
  expect(response.body).not.toBeNull();
});
