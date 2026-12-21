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
import { requireItem, WorkspaceDoc } from '~/server/workflow/documents';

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
  // Starting, editing and making tasks happen in the app, never over HTTP.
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

it.each(['host', 'container'] as const)(
  "stores the %s choice from a local task's Start",
  async (workspaceRuntime) => {
    const { app, owner } = await fixture();
    const task = await storeLocalTask(app, draft, owner);

    expect(
      await app.localTasks.startLocalTask(task.id, { revision: 0, workspaceRuntime }, owner),
    ).toMatchObject({ workspaceRuntime });
    expect((await app.conversations.snapshot(task.id)).ticket.workspaceRuntime).toBe(
      workspaceRuntime,
    );
  },
);

it('chat runtime changes are owner-only and stop when a worktree is recorded', async () => {
  const { app, request, cookie, owner } = await fixture();
  const chat = await app.chats.createChat({ content: 'Hello', mode: 'folder' }, owner);
  const path = `/api/tickets/${chat.key}/workspace-runtime`;

  expect((await request(path, undefined, { workspaceRuntime: 'container' })).status).toBe(401);
  expect((await request(path, cookie, { workspaceRuntime: 'docker' })).status).toBe(400);
  expect((await request(path, cookie, { workspaceRuntime: 'container' })).status).toBe(200);
  expect((await app.conversations.snapshot(chat.key)).ticket.workspaceRuntime).toBe('container');

  const id = await app.conversations.conversationId(chat.key);

  await app.harness.commit(async (tx) => {
    (await tx.doc(WorkspaceDoc, id)).workspace = '/fixture/worktree';
  }, BACKGROUND_CONTEXT);
  expect((await request(path, cookie, { workspaceRuntime: 'host' })).status).toBe(409);
  expect((await app.conversations.snapshot(chat.key)).ticket.workspaceRuntime).toBe('container');
});

it("a sandboxed cron chat keeps its cron's VM when asked to change runtime", async () => {
  const { app, request, cookie, owner } = await fixture();
  const chat = await app.chats.createChat({ content: 'Hello', mode: 'folder' }, owner);
  const id = await app.conversations.conversationId(chat.key);

  await app.harness.commit(async (tx) => {
    Object.assign(await requireItem(tx, id), { sandboxed: true, vm: '/fixture/cron-vm' });
  }, BACKGROUND_CONTEXT);

  const asked = await request(`/api/tickets/${chat.key}/workspace-runtime`, cookie, {
    workspaceRuntime: 'vm',
    vm: '/fixture/other-vm',
  });

  expect(asked.status).toBe(400);
  expect(
    await app.harness.commit(async (tx) => (await requireItem(tx, id)).vm, BACKGROUND_CONTEXT),
  ).toBe('/fixture/cron-vm');
});
