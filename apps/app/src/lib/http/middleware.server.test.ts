import { expect, test } from 'bun:test';

import { Hono } from 'hono';

import { signedInAfter } from './middleware.server';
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
