import { expect, test } from 'bun:test';

import { Hono } from 'hono';

import type { ApiEnv } from '@/lib/http/middleware.server';

import { createRexBridge } from './bridge';
import { rexFixture } from './bridge.fixture';
import { createRexRoutes } from './route';

const hooks = () => ({ streams: new Set<() => void>(), authorized: async () => true });

const routes = (socket: string | undefined) =>
  new Hono<ApiEnv>().route('/api', createRexRoutes(createRexBridge(socket), hooks));

test('refuses a terminal that is not a Rex id', async () => {
  const response = await routes(undefined).request('/api/rex/blocks/home/block:x/events');

  expect(response.status).toBe(400);
});

test("streams a terminal's snapshot and output as base64, and its size as JSON", async () => {
  await using rex = await rexFixture();

  const response = await routes(rex.socket).request(
    `/api/rex/blocks/${rex.session}/${rex.block}/events`,
  );

  const reader = response.body?.getReader();
  let text = '';

  while (!text.includes('event: data')) {
    const chunk = await reader?.read();

    if (!chunk || chunk.done) break;

    text += new TextDecoder().decode(chunk.value);
  }

  await reader?.cancel();

  expect(text).toContain(`event: snapshot\ndata: ${btoa('SNAPSHOT')}`);
  expect(text).toContain('event: resize\ndata: {"cols":40,"rows":12}');
  expect(text).toContain(`event: data\ndata: ${btoa('hello')}`);
});

test('says when Rex cannot take what was typed', async () => {
  const response = await routes('/nonexistent/rex.sock').request(
    '/api/rex/blocks/session:00000000-0000-4000-8000-000000000001/block:00000000-0000-4000-8000-000000000002/input',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ data: 'ls' }),
    },
  );

  expect(response.status).toBe(502);
});
