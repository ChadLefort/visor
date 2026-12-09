import { expect, test } from 'bun:test';

import type { ModelLogin } from '@visor/shared/setup/setup';

import { mountRoutes } from '~/lib/http/routes.fixture';
import { createSetupRoutes } from '~/server/setup/route';

const post = (path: string, body: unknown) =>
  new Request(`http://127.0.0.1:4310${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

test('model sign-in takes a provider id and a way to sign in, and answers of up to 4096 characters', async () => {
  const started: string[] = [];

  const models: ModelLogin = {
    status: async () => ({ providers: [], models: [] }),
    start: async (provider, method) => {
      started.push(`${provider} ${method}`);

      return { provider, method, status: 'waiting' };
    },
    answer: () => {},
    cancel: () => {},
    signOut: async (provider) => {
      started.push(`out ${provider}`);
    },
  };

  const routes = mountRoutes(
    '/api',
    createSetupRoutes({
      models,
      tools: async () => [],
      linkTool: async () => ({ path: '/fixture' }),
    } as unknown as Parameters<typeof createSetupRoutes>[0]),
  );

  const status = async (path: string, body: unknown) =>
    (await routes.fetch(post(path, body))).status;

  expect(await status('/api/setup/models/login', { provider: '../evil', method: 'oauth' })).toBe(
    400,
  );
  expect(await status('/api/setup/models/login', { provider: 'anthropic', method: 'key' })).toBe(
    400,
  );
  expect(await status('/api/setup/models/login', { provider: 'groq', method: 'api_key' })).toBe(
    200,
  );
  expect(started).toEqual(['groq api_key']);
  expect(await status('/api/setup/models/logout', { provider: '../evil' })).toBe(400);
  expect(await status('/api/setup/models/logout', { provider: 'openrouter' })).toBe(200);
  expect(started).toEqual(['groq api_key', 'out openrouter']);

  // Blank is an answer too, like github.com for Copilot's Enterprise question.
  expect(await status('/api/setup/models/answer', { value: '' })).toBe(200);
  expect(await status('/api/setup/models/answer', { value: 'x'.repeat(4097) })).toBe(400);
});

test('linking answers with the link itself, and installing takes a list of skill names', async () => {
  const installed: [string[], boolean | undefined][] = [];
  const removed: [string[], boolean | undefined][] = [];

  const routes = mountRoutes(
    '/api',
    createSetupRoutes({
      linkTool: async () => ({ path: '/home/.local/bin/visor' }),
      installSkills: async (names: string[], force?: boolean) => {
        installed.push([names, force]);

        return { folder: '/home/.agents/skills', skills: [] };
      },
      removeSkills: async (names: string[], force?: boolean) => {
        removed.push([names, force]);

        return { folder: '/home/.agents/skills', skills: [] };
      },
    } as unknown as Parameters<typeof createSetupRoutes>[0]),
  );

  const send = (path: string, body: unknown) => routes.fetch(post(path, body));

  const linked = await send('/api/setup/tools/link', { tool: 'visor' });

  expect(await linked?.json()).toEqual({ path: '/home/.local/bin/visor' });
  expect((await send('/api/setup/skills/install', { names: ['pr-description'] }))?.status).toBe(
    200,
  );
  expect(
    (await send('/api/setup/skills/remove', { names: ['pr-description'], force: true }))?.status,
  ).toBe(200);

  for (const names of [
    undefined,
    'pr-description',
    ['../evil'],
    ['--force'],
    ['-f'],
    ['_leading'],
    [5],
  ]) {
    expect((await send('/api/setup/skills/install', { names }))?.status).toBe(400);
    expect((await send('/api/setup/skills/remove', { names }))?.status).toBe(400);
  }

  expect(installed).toEqual([[['pr-description'], undefined]]);
  expect(removed).toEqual([[['pr-description'], true]]);
});
