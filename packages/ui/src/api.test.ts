import { afterEach, expect, it, mock, spyOn } from 'bun:test';

import { OkSchema } from '@visor/shared/responses';
import { Hono } from 'hono';
import { hc } from 'hono/client';

import { ApiError, call, request } from './api';

afterEach(() => {
  mock.restore();
});

it('asks with the last ETag and keeps its value when the server answers 304', async () => {
  const fetch = spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(Response.json({ ok: true }, { headers: { ETag: 'W/"1"' } }))
    .mockResolvedValueOnce(new Response(null, { status: 304 }));

  const first = await request('/api/tickets/PROJ-1/agents/2', OkSchema);
  const second = await request('/api/tickets/PROJ-1/agents/2', OkSchema);

  expect(second).toBe(first);
  expect(new Headers(fetch.mock.calls[0]?.[1]?.headers).get('If-None-Match')).toBeNull();
  expect(new Headers(fetch.mock.calls[1]?.[1]?.headers).get('If-None-Match')).toBe('W/"1"');
});

it('sends no ETag for a read the server never tagged', async () => {
  const fetch = spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(Response.json({ ok: true }))
    .mockResolvedValueOnce(Response.json({ ok: true }));

  await request('/api/dashboard', OkSchema);
  await request('/api/dashboard', OkSchema);

  expect(new Headers(fetch.mock.calls[1]?.[1]?.headers).get('If-None-Match')).toBeNull();
});

it('keeps only the latest tagged reads', async () => {
  const fetch = spyOn(globalThis, 'fetch');

  for (let index = 0; index < 23; index++) {
    fetch.mockResolvedValueOnce(Response.json({ ok: true }, { headers: { ETag: 'W/"x"' } }));
  }

  for (let index = 0; index < 21; index++) {
    await request(`/api/tickets/PROJ-9/agents/${index}`, OkSchema);
  }

  await request('/api/tickets/PROJ-9/agents/0', OkSchema);
  await request('/api/tickets/PROJ-9/agents/20', OkSchema);

  expect(new Headers(fetch.mock.calls.at(-2)?.[1]?.headers).get('If-None-Match')).toBeNull();
  expect(new Headers(fetch.mock.calls.at(-1)?.[1]?.headers).get('If-None-Match')).toBe('W/"x"');
});

it('keeps error codes through schema-checked reads and the typed Hono client', async () => {
  const payload = { error: 'Wording can change', code: 'settings-conflict' };

  spyOn(globalThis, 'fetch').mockResolvedValue(Response.json(payload, { status: 400 }));

  const read = await request('/api/settings', OkSchema).catch((error: unknown) => error);

  expect(read).toBeInstanceOf(ApiError);
  expect(read).toMatchObject({ status: 400, code: 'settings-conflict', message: payload.error });

  const app = new Hono().get('/settings', (c) => c.json(payload, 400));
  const client = hc<typeof app>('http://fixture', { fetch: app.request });
  const failure = await call(client.settings.$get()).catch((error: unknown) => error);

  expect(failure).toBeInstanceOf(ApiError);
  expect(failure).toMatchObject({ status: 400, code: 'settings-conflict', message: payload.error });
});

it('names the read and failing fields of an unexpected answer, without their values', async () => {
  spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ ok: 'private value' }));

  const failure = await request('/api/tickets/PROJ-1/ci', OkSchema).catch(
    (error: unknown) => error,
  );

  expect(failure).toMatchObject({
    message: 'The server returned an unexpected response. Please refresh and try again.',
    cause: { path: '/api/tickets/PROJ-1/ci', issues: [{ path: 'ok', code: 'invalid_value' }] },
  });
  expect(JSON.stringify(failure instanceof Error ? failure.cause : null)).not.toContain('private');
});
