import { afterEach, expect, it } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { MemoryStorage } from '@earendil-works/pi-durable';

import { mountRoutes } from '~/lib/http/routes.fixture';
import { createFixtureModels, openFixtureApplication } from '~/server/runtime/application.fixture';
import { loadConfig } from '~/server/runtime/config.fixture';

import { createSectionRoutes } from './route';

const OWNER = { id: 'owner', username: 'owner', name: 'Owner' };
const cleanup: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
});

const openSections = async () => {
  const root = await mkdtemp(join(tmpdir(), 'visor-section-route-'));

  const app = await openFixtureApplication({
    config: {
      ...loadConfig({}),
      jiraProjects: { PROJ: [root] },
      database: join(root, 'state.sqlite'),
    },
    storage: new MemoryStorage(),
    modelOptions: createFixtureModels().options,
  });

  cleanup.push(async () => {
    await app.close();
    await rm(root, { recursive: true, force: true });
  });

  const routes = mountRoutes('/api', createSectionRoutes(app.sections));

  return {
    app,
    move: (body: object) =>
      routes.request('/api/sections/move', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }),
  };
};

it('moves a chat within its section', async () => {
  const { app, move } = await openSections();

  await app.chats.createChat({ content: 'First.', mode: 'folder' }, OWNER);
  await app.chats.createChat({ content: 'Second.', mode: 'folder' }, OWNER);

  const shown = (await app.dashboard()).sections?.find(({ id }) => id === 'chats')?.keys ?? [];
  const [top = '', below = ''] = shown;

  const moved = await move({ key: top, target: below, place: 'after' });

  expect(moved.status).toBe(200);
  expect(await moved.json()).toEqual({ ok: true });
  expect((await app.dashboard()).sections?.[0]).toEqual({ id: 'chats', keys: [below, top] });
});

it('refuses a move out of the section, of a row that is gone, or that says no place', async () => {
  const { app, move } = await openSections();
  const chat = await app.chats.createChat({ content: 'A chat.', mode: 'folder' }, OWNER);

  await app.jira.createTicket({ key: 'PROJ-1', summary: 'A ticket', description: '' });

  const across = await move({ key: chat.key, target: 'PROJ-1', place: 'before' });

  expect(across.status).toBe(400);
  expect(await across.json()).toMatchObject({ error: expect.stringContaining('own section') });
  expect((await move({ key: 'gone', target: chat.key, place: 'before' })).status).toBe(409);
  expect((await move({ key: chat.key, target: 'PROJ-1' })).status).toBe(400);
});
