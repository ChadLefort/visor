import { afterEach, expect, it } from 'bun:test';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { MemoryStorage } from '@earendil-works/pi-durable';
import type { LocalTask } from '@visor/shared/tasks/local-tasks';

import { createApiHandler } from '@/server/api';
import { createAuthFixture } from '@/server/auth/auth.fixture';
import { createMemorySecretRows } from '@/server/database/secret-rows';
import { openApplication } from '@/server/runtime/application';
import { createFixtureModels } from '@/server/runtime/application.fixture';
import { loadConfig } from '@/server/runtime/config.fixture';
import { createMemorySettings } from '@/server/settings/settings.fixture';
import { requireItem, WorkspaceDoc } from '@/server/workflow/documents';

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanups.splice(0).reverse()) await close();
});

const draft = {
  title: 'Write a brief',
  body: 'Use only the supplied notes.',
  planning: 'backlog',
};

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

  const signedIn = await request('/api/auth/sign-in/username', undefined, owner.credentials);
  const cookie = signedIn.headers.get('set-cookie')?.split(';')[0];

  if (!cookie) throw new Error('Expected an owner session.');

  return { app, models, request, cookie, owner: owner.owner };
};

type Fixture = Awaited<ReturnType<typeof fixture>>;

const expectGuardedEdits = async ({ request, cookie }: Fixture, task: LocalTask) => {
  expect(
    (
      await request(`/api/local-tasks/${task.id}/edit`, cookie, {
        ...draft,
        planning: 'ready',
        revision: 0,
      })
    ).status,
  ).toBe(200);
  expect(
    (await request(`/api/local-tasks/${task.id}/edit`, cookie, { ...draft, revision: 0 })).status,
  ).toBe(409);
  expect(
    (
      await request(`/api/local-tasks/${task.id}/start`, cookie, {
        revision: 1,
        permission: 'auto',
      })
    ).status,
  ).toBe(400);
  expect((await request('/api/local-tasks/PROJ-123/start', cookie, { revision: 0 })).status).toBe(
    404,
  );
  expect(
    (
      await request(`/api/local-tasks/${task.id}/edit?status=done`, cookie, {
        ...draft,
        revision: 1,
      })
    ).status,
  ).toBe(400);
};

const expectGuardedDelete = async ({ app, request, cookie }: Fixture, deleting: string) => {
  expect((await request(deleting, undefined, { revision: 1 })).status).toBe(401);
  expect(
    (await request(deleting, cookie, { revision: 1 }, 'https://untrusted.example')).status,
  ).toBe(403);
  expect((await request('/api/local-tasks/PROJ-123/delete', cookie, { revision: 1 })).status).toBe(
    404,
  );
  expect((await request(deleting, cookie)).status).toBe(405);
  expect((await request(deleting, cookie, { revision: 1, force: true })).status).toBe(400);
  expect((await request(deleting, cookie, { revision: 0 })).status).toBe(409);

  const removed = await request(deleting, cookie, { revision: 1 });

  expect(removed.status).toBe(200);
  expect(await removed.json()).toEqual({ deleted: true });
  expect((await app.dashboard()).localTasks).toEqual([]);
};

it('guards persistent local planning with session, origin, strict input and CAS checks while automatic execution is off', async () => {
  const local = await fixture();
  const { app, models, request, cookie } = local;

  expect((await request('/api/local-tasks', undefined, draft)).status).toBe(401);
  expect(
    (await request('/api/local-tasks', cookie, draft, 'https://untrusted.example')).status,
  ).toBe(403);
  expect(
    (await request('/api/local-tasks', cookie, { ...draft, status: 'completed' })).status,
  ).toBe(400);

  const response = await request('/api/local-tasks', cookie, draft);

  expect(response.status).toBe(201);

  const task: LocalTask = await response.json();

  expect(task.id.startsWith('task-')).toBe(true);
  await expectGuardedEdits(local, task);

  const deleting = `/api/local-tasks/${task.id}/delete`;

  await expectGuardedDelete(local, deleting);
  expect((await request('/api/auth/sign-out', cookie, {})).status).toBe(200);
  expect((await request(deleting, cookie, { revision: 1 })).status).toBe(401);
  expect(
    (await request(`/api/local-tasks/${task.id}/edit`, cookie, { ...draft, revision: 1 })).status,
  ).toBe(401);
  expect(models.faux.state.callCount).toBe(0);
  expect((await app.dashboard()).tickets).toEqual([]);
});

it('guards planning moves for every ticket source with session, origin, strict DTO and board CAS checks', async () => {
  const { app, models, request, cookie } = await fixture();
  const created = await request('/api/local-tasks', cookie, draft);
  const task: LocalTask = await created.json();
  const input = { revision: 0, id: task.id, column: 'Done', beforeId: null };
  const path = '/api/local-tasks/board/move';

  expect((await request(path, undefined, input)).status).toBe(401);
  expect((await request(path, cookie, input, 'https://untrusted.example')).status).toBe(403);
  expect((await request(`${path}?status=completed`, cookie, input)).status).toBe(400);
  expect((await request(path, cookie, { ...input, status: 'completed' })).status).toBe(400);
  expect((await request(path, cookie, { ...input, id: 'PROJ-999' })).status).toBe(400);

  const moved = await request(path, cookie, input);

  expect(moved.status).toBe(200);
  expect(await moved.json()).toMatchObject({ revision: 1, columns: { [task.id]: 'Done' } });
  expect((await request(path, cookie, input)).status).toBe(409);
  expect((await app.dashboard()).localTasks).toEqual([task]);
  expect((await app.dashboard()).tickets).toEqual([]);
  expect(models.faux.state.callCount).toBe(0);
  expect((await request('/api/auth/sign-out', cookie, {})).status).toBe(200);
  expect((await request(path, cookie, { ...input, revision: 1 })).status).toBe(401);
});

it('moves through a real authenticated session when workflow and authentication share the locked SQLite store', async () => {
  const { app, models, request, cookie } = await fixture(true);
  const response = await request('/api/local-tasks', cookie, draft);

  expect(response.status).toBe(201);

  const task: LocalTask = await response.json();
  const input = { revision: 0, id: task.id, column: 'Ready', beforeId: null };
  const moved = await request('/api/local-tasks/board/move', cookie, input);

  expect(moved.status).toBe(200);
  expect(await moved.json()).toMatchObject({ revision: 1, columns: { [task.id]: 'Ready' } });
  expect((await app.dashboard()).boardPlanning?.columns[task.id]).toBe('Ready');
  expect((await request('/api/auth/sign-out', cookie, {})).status).toBe(200);
  expect(
    (
      await request('/api/local-tasks/board/move', cookie, {
        ...input,
        revision: 1,
        column: 'Done',
      })
    ).status,
  ).toBe(401);
  expect((await app.dashboard()).boardPlanning?.revision).toBe(1);
  expect(models.faux.state.callCount).toBe(0);
});

it('keeps a started task and its run when a delete is stale', async () => {
  const { request, cookie } = await fixture();
  const task: LocalTask = await (await request('/api/local-tasks', cookie, draft)).json();

  await request(`/api/local-tasks/${task.id}/start`, cookie, { revision: 0 });

  expect(
    (await request(`/api/local-tasks/${task.id}/delete`, cookie, { revision: 0 })).status,
  ).toBe(409);
  expect((await request(`/api/tickets/${task.id}`, cookie)).status).toBe(200);
});

it('routes authenticated local runs through the conversation and SSE endpoints', async () => {
  const { request, cookie } = await fixture();
  const created = await request('/api/local-tasks', cookie, draft);
  const task: LocalTask = await created.json();
  const started = await request(`/api/local-tasks/${task.id}/start`, cookie, { revision: 0 });

  expect(started.status).toBe(200);

  const ticket = await started.json();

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
  'stores the %s choice from Board Start',
  async (workspaceRuntime) => {
    const { app, request, cookie } = await fixture();
    const created = await request('/api/local-tasks', cookie, draft);
    const task = (await created.json()) as LocalTask;

    const started = await request(`/api/local-tasks/${task.id}/start`, cookie, {
      revision: 0,
      workspaceRuntime,
    });

    expect(started.status).toBe(200);
    expect((await started.json()).workspaceRuntime).toBe(workspaceRuntime);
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

it('Board Start keeps the prepared runtime when a chat becomes a task', async () => {
  const { app, request, cookie, owner } = await fixture();

  const chat = await app.chats.createChat(
    { content: 'Keep this workspace', mode: 'folder' },
    owner,
  );

  expect(chat.workspaceRuntime).toBe('host');

  const task = await app.conversations.addChatToBoard(chat.key, owner);
  const id = await app.conversations.conversationId(chat.key);

  await app.harness.commit(async (tx) => {
    const item = await requireItem(tx, id);

    item.workspace = '/fixture/worktree';
    item.workspaceRuntime = 'container';
    Object.assign(await tx.doc(WorkspaceDoc, id), { workspace: item.workspace, mode: 'container' });
  }, BACKGROUND_CONTEXT);

  const response = await request(`/api/local-tasks/${task.id}/start`, cookie, {
    revision: task.revision,
    workspaceRuntime: 'host',
  });

  expect(response.status).toBe(200);
  expect((await response.json()).workspaceRuntime).toBe('container');
});
