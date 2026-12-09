import { afterEach, expect, it } from 'bun:test';

import { MemoryStorage } from '@earendil-works/pi-durable';

import { createLocalFixture } from '~/server/auth/local.fixture';
import { createMemorySecretRows } from '~/server/database/secret-rows';
import { openApplication } from '~/server/runtime/application';
import { loadConfig } from '~/server/runtime/config.fixture';
import { createMemorySettings } from '~/server/settings/settings.fixture';

import { createApiHandler } from '../api/api';

const cleanups: (() => Promise<void>)[] = [];
const password = 'fixture-mcp-password';

afterEach(async () => {
  for (const close of cleanups.splice(0).reverse()) await close();
});

it('makes an MCP client only with the current password, never with a session alone', async () => {
  const f = await createLocalFixture();

  cleanups.push(f.close);

  const config = loadConfig({ PUBLIC_ORIGIN: f.origin });

  const app = await openApplication({
    config,
    settings: createMemorySettings(config),
    secrets: createMemorySecretRows(),
    storage: new MemoryStorage(),
  });

  const api = createApiHandler(app, config, f.auth);

  cleanups.push(async () => {
    await api.close();
    await app.close();
  });

  const local = await f.login();

  await f.auth.setPassword(local.headers, password);

  const create = (body: object) =>
    api.fetch(
      new Request(`${f.origin}/api/mcp-clients`, {
        method: 'POST',
        headers: {
          cookie: local.headers.get('cookie') ?? '',
          host: new URL(f.origin).host,
          origin: f.origin,
          'content-type': 'application/json',
        },
        body: JSON.stringify(body),
      }),
      '127.0.0.1',
    );

  expect((await create({ name: 'Codex' })).status).toBe(400);

  const wrong = await create({ name: 'Codex', password: 'fixture-wrong-password' });

  expect(wrong.status).toBe(401);
  expect(await wrong.json()).toMatchObject({ code: 'incorrect-password' });
  expect(await app.mcpTokens.clients.list()).toEqual([]);

  const made = await create({ name: 'Codex', password });

  expect(made.status).toBe(201);
  expect((await app.mcpTokens.clients.list()).map(({ name }) => name)).toEqual(['Codex']);
});
