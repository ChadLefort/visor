import { afterEach, expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { fauxAssistantMessage } from '@earendil-works/pi-ai/providers/faux';
import { MemoryStorage } from '@earendil-works/pi-durable';

import { mountRoutes } from '@/lib/http/routes.fixture';
import type { Application } from '@/server/runtime/application';
import {
  createFixtureModels,
  FIXTURE_OWNER,
  openFixtureApplication,
  seedProjects,
} from '@/server/runtime/application.fixture';
import { loadConfig } from '@/server/runtime/config.fixture';

import { ItemDoc, requireItem } from './documents';
import { createTicketRoutes } from './route';

const context = BACKGROUND_CONTEXT;
const cleanup: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
});

const openApp = async () => {
  const root = await mkdtemp(join(tmpdir(), 'visor-workflow-mention-'));
  const { options, faux } = createFixtureModels();

  await Bun.spawn(['git', 'init', '--quiet', root]).exited;
  faux.setResponses(Array.from({ length: 40 }, () => fauxAssistantMessage('Noted.')));

  const app = await openFixtureApplication({
    config: {
      ...loadConfig({}),
      jiraProjects: { PROJ: [root] },
      database: join(root, 'state.sqlite'),
    },
    storage: new MemoryStorage(),
    modelOptions: options,
  });

  cleanup.push(async () => {
    await app.close();
    await rm(root, { recursive: true, force: true });
  });

  await seedProjects(app, [root]);

  return {
    app,
    root,
    routes: mountRoutes(
      '/api',
      createTicketRoutes(app, () => new Response()),
    ),
  };
};

const settle = async (app: Application, key: string) => {
  const id = await app.conversations.conversationId(key);

  await (await app.harness.conversation(id, context))?.waitForIdle(context);

  return { id, item: (await app.harness.snapshot(ItemDoc, id, context))?.item };
};

// The owner's message as the composer sends it.
const send = async (routes: ReturnType<typeof mountRoutes>, key: string, content: string) => {
  const response = await routes.request(`/api/tickets/${key}/messages`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ content, requestId: crypto.randomUUID() }),
  });

  expect(response.status).toBe(202);
};

test('staged work moves to a workflow the owner names until its first stage reports', async () => {
  const { app, routes } = await openApp();

  await app.jira.createTicket({ key: 'PROJ-1', summary: 'Look', description: '' });
  await settle(app, 'PROJ-1');
  await send(routes, 'PROJ-1', 'Use @workflow:research-only for this.');

  const moved = await settle(app, 'PROJ-1');

  expect(moved.item).toMatchObject({ workflow: 'research-only', stage: 'research' });

  // Once its first stage planned the work, naming another changes nothing.
  await app.harness.commit(async (tx) => {
    (await requireItem(tx, moved.id)).stagePlan = ['research'];
  }, context);
  await send(routes, 'PROJ-1', 'Actually @workflow:default.');
  expect((await settle(app, 'PROJ-1')).item?.workflow).toBe('research-only');

  // An id that isn't a workflow stays plain text.
  await app.jira.createTicket({ key: 'PROJ-2', summary: 'Look', description: '' });
  await settle(app, 'PROJ-2');
  await send(routes, 'PROJ-2', 'Use @workflow:nothing-like-it.');
  expect((await settle(app, 'PROJ-2')).item).not.toHaveProperty('workflow');
});

test('a chat takes on a workflow the owner names, in its project, or only one that changes no files without one', async () => {
  const { app, root, routes } = await openApp();

  const project = await app.chats.createChat(
    { content: 'Hello.', folder: root, mode: 'folder' },
    FIXTURE_OWNER,
  );

  await settle(app, project.key);
  await send(routes, project.key, 'Take @workflow:default.');
  expect((await settle(app, project.key)).item).toMatchObject({
    kind: 'coding',
    stage: 'research',
    sourceRepo: root,
  });

  const general = await app.chats.createChat({ content: 'Hello.', mode: 'folder' }, FIXTURE_OWNER);

  await settle(app, general.key);
  await send(routes, general.key, 'Take @workflow:default.');
  expect((await settle(app, general.key)).item?.kind).toBe('chat');

  await send(routes, general.key, 'Then @workflow:research-only.');
  expect((await settle(app, general.key)).item).toMatchObject({
    kind: 'general',
    workflow: 'research-only',
  });
});

test("a new chat's first message can name its workflow", async () => {
  const { app } = await openApp();

  const started = await app.chats.createChat(
    { content: '@workflow:research-only What does it do?', mode: 'folder' },
    FIXTURE_OWNER,
  );

  expect(started).toMatchObject({ kind: 'general', workflow: 'research-only', stage: 'research' });
});
