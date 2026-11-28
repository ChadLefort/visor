import { expect, test } from 'bun:test';

import { Hono } from 'hono';

import type { ApiEnv } from '~/lib/http/middleware.server';
import { mountRoutes } from '~/lib/http/routes.fixture';
import { FIXTURE_OWNER } from '~/server/runtime/application.fixture';

import type { PiForkActions } from './actions';
import { createPiForkRoutes } from './route';

const id = 'a'.repeat(64);

const fork = {
  id,
  ticketKey: 'PROJ-42',
  checkpointId: 'checkpoint',
  createdAt: '2026-11-08T00:00:00.000Z',
  contextScope: 'main-current-context' as const,
  messageCount: 1,
  sha256: 'b'.repeat(64),
  bytes: 100,
};

const fixture = (overrides: Partial<PiForkActions> = {}) => {
  let signedIn = true;

  const actions: PiForkActions = {
    prepare: async () => ({ checkpointId: 'checkpoint' }),
    create: async () => fork,
    command: async () => ({
      forkId: id,
      cwd: '/fixture',
      command: 'pi --session fixture',
      contextOnly: true,
    }),
    download: async () => ({ filename: 'PROJ-42-pi-context.jsonl', jsonl: '{"type":"session"}\n' }),
    ...overrides,
  };

  const api = mountRoutes(
    '/api',
    new Hono<ApiEnv>()
      .use(async (c, next) => {
        c.set('session', { owner: FIXTURE_OWNER, sessionId: 'fixture' });
        c.set('authorized', async () => signedIn);
        await next();
      })
      .route(
        '/',
        createPiForkRoutes(async () => actions),
      ),
  );

  return {
    signOut: () => {
      signedIn = false;
    },
    request: (path = '', init?: RequestInit) =>
      api.request(`http://localhost/api/tickets/PROJ-42/pi-fork${path}`, init),
  };
};

test('exports JSON and owner-bound downloads with the isolated export headers', async () => {
  const f = fixture();
  const prepared = await f.request();

  expect(await prepared.json()).toEqual({ checkpointId: 'checkpoint' });
  expect(prepared.headers.get('cache-control')).toBe('no-store');
  expect(prepared.headers.get('content-security-policy')).toBe(
    "default-src 'none'; frame-ancestors 'none'; base-uri 'none'",
  );

  const created = await f.request('', {
    method: 'POST',
    body: JSON.stringify({ requestId: 'request', checkpointId: 'checkpoint' }),
  });

  expect(await created.json()).toEqual(fork);

  const download = await f.request(`/${id}/session.jsonl`);

  expect(download.headers.get('content-type')).toBe('application/x-ndjson; charset=utf-8');
  expect(download.headers.get('content-disposition')).toBe(
    'attachment; filename="PROJ-42-pi-context.jsonl"',
  );
  expect(await download.text()).toBe('{"type":"session"}\n');
  expect((await f.request(`/${id}/command`)).status).toBe(200);
});

test('keeps export query, method, body and artifact-path refusals distinct', async () => {
  const f = fixture();

  expect((await f.request('?extra=1', { method: 'DELETE' })).status).toBe(400);
  // A method the export doesn't take is an unknown endpoint, as across the API.
  expect((await f.request('', { method: 'DELETE' })).status).toBe(404);
  expect((await f.request(`/${id}/command`, { method: 'POST' })).status).toBe(404);
  expect((await f.request('/invalid/command')).status).toBe(404);
  expect((await f.request(`/${id}/unknown`)).status).toBe(404);
  expect((await f.request('', { method: 'POST', body: '{}' })).status).toBe(400);
  expect((await f.request('', { method: 'POST', body: 'not JSON' })).status).toBe(400);
});

test('a sign-out during export wins over both successful and failed reads', async () => {
  for (const fails of [false, true]) {
    const f = fixture({
      prepare: async () => {
        f.signOut();

        if (fails) throw new Error('private fixture failure');

        return { checkpointId: 'checkpoint' };
      },
    });

    const response = await f.request();

    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: 'Sign in to export a Pi session.' });
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff');
  }
});

test('artifact errors stay private and a stale export remains a typed result', async () => {
  const stale = {
    kind: 'rejected' as const,
    code: 'STALE_CHECKPOINT' as const,
    requestId: 'request',
    checkpointId: 'checkpoint',
  };

  const f = fixture({
    create: async () => stale,
    download: async () => {
      throw new Error('private fixture failure');
    },
  });

  const missing = await f.request(`/${id}/session.jsonl`);

  expect(missing.status).toBe(404);
  expect(await missing.text()).not.toContain('private fixture failure');

  const created = await f.request('', {
    method: 'POST',
    body: JSON.stringify({ requestId: 'request', checkpointId: 'checkpoint' }),
  });

  expect(await created.json()).toEqual(stale);
});

test('keeps the isolated policy on refused exports too', async () => {
  const f = fixture();

  const responses = [
    await f.request('?extra=1'),
    await f.request('', { method: 'DELETE' }),
    await f.request('', { method: 'POST', body: '{}' }),
    await f.request('', { method: 'POST', body: 'not JSON' }),
  ];

  f.signOut();
  responses.push(await f.request());

  for (const response of responses)
    expect(response.headers.get('content-security-policy')).toBe(
      "default-src 'none'; frame-ancestors 'none'; base-uri 'none'",
    );
});
