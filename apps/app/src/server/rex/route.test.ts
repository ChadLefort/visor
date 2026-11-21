import { expect, test } from 'bun:test';

import { mountRoutes } from '@/lib/http/routes.fixture';

import { createRexBridge } from './bridge';
import { rexFixture } from './bridge.fixture';
import { createRexRoutes } from './route';

const hooks = () => ({ streams: new Set<() => void>(), authorized: async () => true });

const routes = (socket: string | undefined) =>
  mountRoutes('/api', createRexRoutes(createRexBridge(socket), hooks));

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

test('runs an action on a session and refuses one that isn’t', async () => {
  await using rex = await rexFixture();
  const app = routes(rex.socket);

  const post = (session: string, body: object) =>
    app.request(`/api/rex/sessions/${session}/actions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });

  const done = await post(rex.session, { action: 'zoom', block: rex.block });

  expect(await done.json()).toEqual({ focus: { session: rex.session, block: rex.block } });
  expect((await post(rex.session, { action: 'format-disk' })).status).toBe(400);
  expect((await post('home', { action: 'zoom' })).status).toBe(400);
});
