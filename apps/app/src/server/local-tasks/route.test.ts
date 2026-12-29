import { afterEach, expect, it } from 'bun:test';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { MemoryStorage } from '@earendil-works/pi-durable';

import { createApiHandler } from '~/server/api/api';
import { createAuthFixture } from '~/server/auth/auth.fixture';
import { createMemorySecretRows } from '~/server/database/secret-rows';
import { storeLocalTask } from '~/server/local-tasks/local-tasks.fixture';
import { openApplication } from '~/server/runtime/application';
import { createFixtureModels } from '~/server/runtime/application.fixture';
import { loadConfig } from '~/server/runtime/config.fixture';
import { createMemorySettings } from '~/server/settings/settings.fixture';
import { requireItem } from '~/server/workflow/documents';

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanups.splice(0).reverse()) await close();
});

const draft = { title: 'Write a brief', body: 'Use only the supplied notes.' };

const fixture = async (sharedStore = false) => {
  const origin = loadConfig().origin;
  const owner = await createAuthFixture(origin);

  const config = loadConfig(sharedStore ? { VISOR_DATABASE: owner.database } : {});

  const models = createFixtureModels();

  const app = await openApplication({
    config,
    settings: createMemorySettings(config),
    secrets: createMemorySecretRows(),
    storage: sharedStore ? await owner.store.openStorage() : new MemoryStorage(),
    modelOptions: models.options,
  });

  const api = createApiHandler(app, config, owner.auth);

  cleanups.push(async () => {
    await api.close();
    await app.close();
    await owner.close();
  });

  const request = (path: string, cookie?: string, input?: unknown, origin = config.origin) =>
    api.fetch(
      new Request(`${config.origin}${path}`, {
        method: input === undefined ? 'GET' : 'POST',
        headers: {
          Host: new URL(config.origin).host,
          Origin: origin,
          ...(cookie ? { Cookie: cookie } : {}),
        },
        ...(input === undefined ? {} : { body: JSON.stringify(input) }),
      }),
    );

  const signedIn = await request('/api/auth/sign-in', undefined, owner.credentials);
  const cookie = signedIn.headers.get('set-cookie')?.split(';')[0];

  if (!cookie) throw new Error('Expected an owner session.');

  return { app, models, request, cookie, owner: owner.owner };
};

it('deletes a local task only for a signed-in owner, from this origin, at its current revision', async () => {
  const { app, models, request, cookie, owner } = await fixture();
  const task = await storeLocalTask(app, draft, owner);
  const deleting = `/api/local-tasks/${task.id}/delete`;

  expect((await request(deleting, undefined, { revision: 0 })).status).toBe(401);
  expect(
    (await request(deleting, cookie, { revision: 0 }, 'https://untrusted.example')).status,
  ).toBe(403);
  expect((await request('/api/local-tasks/PROJ-123/delete', cookie, { revision: 0 })).status).toBe(
    404,
  );
  expect((await request(deleting, cookie)).status).toBe(405);
  expect((await request(`${deleting}?status=done`, cookie, { revision: 0 })).status).toBe(400);
  expect((await request(deleting, cookie, { revision: 0, force: true })).status).toBe(400);
  expect((await request(deleting, cookie, { revision: 1 })).status).toBe(409);
  expect((await request(`/api/local-tasks/${task.id}/start`, cookie, { revision: 0 })).status).toBe(
    404,
  );
  expect((await request('/api/local-tasks', cookie, draft)).status).toBe(404);

  const removed = await request(deleting, cookie, { revision: 0 });

  expect(removed.status).toBe(200);
  expect(await removed.json()).toEqual({ deleted: true });
  expect((await app.dashboard()).localTasks).toEqual([]);
  expect(models.faux.state.callCount).toBe(0);
});

it('deletes through a real authenticated session when workflow and authentication share the locked SQLite store', async () => {
  const { app, request, cookie, owner } = await fixture(true);
  const task = await storeLocalTask(app, draft, owner);
  const deleting = `/api/local-tasks/${task.id}/delete`;

  expect((await request('/api/auth/sign-out', cookie, {})).status).toBe(200);
  expect((await request(deleting, cookie, { revision: 0 })).status).toBe(401);
  expect((await app.dashboard()).localTasks).toMatchObject([{ id: task.id }]);
});

it('keeps a started task and its run when a delete is stale', async () => {
  const { app, request, cookie, owner } = await fixture();
  const task = await storeLocalTask(app, draft, owner);

  await app.localTasks.startLocalTask(task.id, { revision: 0 }, owner);

  expect(
    (await request(`/api/local-tasks/${task.id}/delete`, cookie, { revision: 0 })).status,
  ).toBe(409);
  expect((await request(`/api/tickets/${task.id}`, cookie)).status).toBe(200);
});

it('routes authenticated local runs through the conversation and SSE endpoints', async () => {
  const { app, request, cookie, owner } = await fixture();
  const task = await storeLocalTask(app, draft, owner);
  const ticket = await app.localTasks.startLocalTask(task.id, { revision: 0 }, owner);

  expect(ticket.key).toBe(task.id);
  expect((await request(`/api/tickets/${task.id}`)).status).toBe(401);
  expect((await request(`/api/tickets/${task.id}`, cookie)).status).toBe(200);
  expect((await request('/api/tickets/task-invalid', cookie)).status).toBe(404);

  const stream = await request(`/api/tickets/${task.id}/events`, cookie);

  expect(stream.status).toBe(200);
  expect(stream.headers.get('content-type')).toBe('text/event-stream');

  const reader = stream.body?.getReader();

  if (!reader) throw new Error('Expected snapshot stream.');

  try {
    const chunk = await reader.read();

    expect(new TextDecoder().decode(chunk.value)).toContain('event: snapshot');
  } finally {
    await reader.cancel();
  }

  expect((await request('/api/dashboard', cookie)).status).toBe(200);
});

it('only the owner moves old work here, and nothing moves into a VM', async () => {
  const { app, request, cookie, owner } = await fixture();
  const chat = await app.chats.createChat({ content: 'Hello', mode: 'folder' }, owner);
  const path = `/api/tickets/${chat.key}/workspace-runtime`;
  const id = await app.conversations.conversationId(chat.key);
  const runtime = async () => (await app.conversations.snapshot(chat.key)).ticket.workspaceRuntime;

  expect((await request(path, cookie, { workspaceRuntime: 'docker' })).status).toBe(400);

  const refused = await request(path, cookie, { workspaceRuntime: 'vm' });

  expect(refused.status).toBe(400);
  expect((await refused.json()).error).toContain('can’t move into a VM');
  expect(await runtime()).toBe('host');

  await app.harness.commit(async (tx) => {
    (await requireItem(tx, id)).workspaceRuntime = 'vm';
  }, BACKGROUND_CONTEXT);
  expect((await request(path, undefined, { workspaceRuntime: 'host' })).status).toBe(401);
  expect(await runtime()).toBe('vm');
  expect((await request(path, cookie, { workspaceRuntime: 'host' })).status).toBe(200);
  expect(await runtime()).toBe('host');
});
