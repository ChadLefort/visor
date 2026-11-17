import { afterEach, expect, it } from 'bun:test';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { fauxAssistantMessage } from '@earendil-works/pi-ai/providers/faux';
import { AgentDoc, MemoryStorage } from '@earendil-works/pi-durable';
import type { Todo } from '@visor/shared/todo-list';
import type { CreateTicket } from '@visor/shared/types';

import { createApiHandler } from '@/server/api';
import { createAuthFixture } from '@/server/auth/auth.fixture';
import { createMemorySecretRows } from '@/server/database/secret-rows';
import { openApplication } from '@/server/runtime/application';
import {
  createFixtureModels,
  seedProjects,
  settleChat,
} from '@/server/runtime/application.fixture';
import { loadConfig } from '@/server/runtime/config.fixture';
import { createMemorySettings } from '@/server/settings/settings.fixture';
import { linkTodoConversation } from '@/server/todos/actions';
import { occurrenceId } from '@/server/todos/completion';
import { TodoListDoc } from '@/server/todos/documents';
import { BoardDoc } from '@/server/workflow/documents';

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanups.splice(0).reverse()) await close();
});

const draft = { title: 'Water the plants', notes: 'The **big** fern first.' };

// `assigned` is what Jira says is assigned to the owner; its tickets start in `workspace`.
const fixture = async ({ assigned = [] as CreateTicket[], workspace = tmpdir() } = {}) => {
  const origin = loadConfig().origin;
  const owner = await createAuthFixture(origin);
  const config = loadConfig({ JIRA_WORKSPACE: workspace });
  const models = createFixtureModels();

  const app = await openApplication({
    config,
    settings: createMemorySettings(config),
    secrets: createMemorySecretRows(),
    storage: new MemoryStorage(),
    modelOptions: models.options,
    jiraReader: async () => assigned,
  });

  await seedProjects(app, config.jiraProjects?.PROJ ?? []);

  const api = createApiHandler(app, config, owner.auth);

  cleanups.push(async () => {
    await api.close();
    await app.close();
    await owner.close();
  });

  const request = (path: string, cookie?: string, input?: unknown, from = config.origin) =>
    api.fetch(
      new Request(`${config.origin}${path}`, {
        method: input === undefined ? 'GET' : 'POST',
        headers: {
          Host: new URL(config.origin).host,
          Origin: from,
          ...(cookie ? { Cookie: cookie } : {}),
        },
        ...(input === undefined ? {} : { body: JSON.stringify(input) }),
      }),
    );

  const signedIn = await request('/api/auth/sign-in/username', undefined, owner.credentials);
  const cookie = signedIn.headers.get('set-cookie')?.split(';')[0];

  if (!cookie) throw new Error('Expected an owner session.');

  const create = async (input: object = draft): Promise<Todo> => {
    const response = await request('/api/todos', cookie, input);

    expect(response.status).toBe(201);

    return response.json();
  };

  return { app, models, request, cookie, create, owner: owner.owner };
};

it('makes, lists and edits to-dos behind a session, a trusted origin and strict input', async () => {
  const { app, models, request, cookie, create } = await fixture();

  expect((await request('/api/todos', undefined, draft)).status).toBe(401);
  expect((await request('/api/todos')).status).toBe(401);
  expect((await request('/api/todos', cookie, draft, 'https://untrusted.example')).status).toBe(
    403,
  );
  expect((await request('/api/todos?force=true', cookie, draft)).status).toBe(400);
  expect((await request('/api/todos', cookie, { ...draft, planning: 'ready' })).status).toBe(400);
  expect((await request('/api/todos', cookie, { ...draft, title: ' ' })).status).toBe(400);
  expect(
    (
      await request('/api/todos', cookie, {
        ...draft,
        repeat: { kind: 'monthly', day: 1, times: ['09:00'] },
      })
    ).status,
  ).toBe(400);

  const todo = await create({
    ...draft,
    dueAt: '2099-01-01T09:00:00Z',
    timeZone: 'UTC',
    conversationKeys: ['PROJ-123'],
    urls: ['https://example.test/notes'],
  });

  expect(todo).toMatchObject({ ...draft, revision: 0, conversationKeys: ['PROJ-123'] });
  expect(todo.id).toStartWith('todo-');
  expect(todo).not.toHaveProperty('owner');
  expect(await (await request('/api/todos', cookie)).json()).toEqual([todo]);
  expect((await app.dashboard()).todos).toEqual([todo]);
  expect(
    (await request('/api/todos/__proto__/edit', cookie, { ...draft, revision: 0 })).status,
  ).toBe(404);
  expect(
    (await request(`/api/todos/${todo.id}/edit`, cookie, { ...draft, revision: 1 })).status,
  ).toBe(409);

  // An edit sends the whole to-do, so what it leaves out is cleared.
  const edited = await request(`/api/todos/${todo.id}/edit`, cookie, { ...draft, revision: 0 });

  expect(edited.status).toBe(200);
  expect(await edited.json()).toEqual({
    ...draft,
    id: todo.id,
    revision: 1,
    createdAt: todo.createdAt,
    updatedAt: expect.any(String),
  });
  expect((await app.dashboard()).localTasks).toEqual([]);
  expect(models.faux.state.callCount).toBe(0);

  await request('/api/auth/sign-out', cookie, {});
  expect((await request(`/api/todos/${todo.id}/complete`, cookie, { revision: 1 })).status).toBe(
    401,
  );
});

it('completes and reopens with revision checks and never starts agent work', async () => {
  const { app, models, request, cookie, create } = await fixture();
  const todo = await create();
  const path = `/api/todos/${todo.id}`;

  for (const action of ['complete', 'reopen']) {
    expect((await request(`${path}/${action}`, cookie, { revision: 0, force: true })).status).toBe(
      400,
    );
    expect((await request(`${path}/${action}`, cookie, { revision: -1 })).status).toBe(400);
  }

  const responses = await Promise.all([
    request(`${path}/complete`, cookie, { revision: 0 }),
    request(`${path}/complete`, cookie, { revision: 0 }),
  ]);

  expect(responses.map((response) => response.status).sort()).toEqual([200, 409]);

  const [completed] = (await app.dashboard()).todos ?? [];

  expect(completed).toMatchObject({ revision: 1, completedAt: expect.any(String) });
  expect((await request(`${path}/reopen`, cookie, { revision: 0 })).status).toBe(409);

  const reopened = await request(`${path}/reopen`, cookie, { revision: 1 });

  expect(reopened.status).toBe(200);
  expect(await reopened.json()).toEqual({ ...todo, revision: 2, updatedAt: expect.any(String) });
  expect((await app.dashboard()).tickets).toEqual([]);
  expect((await app.dashboard()).chats).toEqual([]);
  expect(models.faux.state.callCount).toBe(0);
});

it('completing a repeating to-do adds its next occurrence, named from its series', async () => {
  const { app, request, cookie, create } = await fixture();

  const monthly = await create({
    ...draft,
    dueAt: '2099-01-31T14:00:00Z',
    timeZone: 'America/New_York',
    repeat: { kind: 'monthly', day: 31, times: ['09:00'] },
  });

  const completed = await request(`/api/todos/${monthly.id}/complete`, cookie, { revision: 0 });

  expect(completed.status).toBe(200);
  expect(await completed.json()).toMatchObject({ completedAt: expect.any(String), revision: 1 });

  const nextId = occurrenceId(monthly.id, '2099-02-28T14:00:00.000Z');
  const todos = async () => (await app.dashboard()).todos ?? [];
  const advanced = (await todos()).find((todo) => todo.id === nextId);

  expect(advanced).toMatchObject({
    title: monthly.title,
    dueAt: '2099-02-28T14:00:00.000Z',
    series: monthly.id,
    revision: 0,
  });
  expect(advanced).not.toHaveProperty('completedAt');
  expect((await todos()).map((todo) => todo.id)).toEqual([nextId, monthly.id]);

  // The next one along keeps the first occurrence's series, and is named from the one before it.
  await request(`/api/todos/${nextId}/complete`, cookie, { revision: 0 });
  expect((await todos()).map((todo) => todo.id)).toContain(
    occurrenceId(nextId, '2099-03-31T13:00:00.000Z'),
  );

  // An overdue one brings the date after it, not the first one still ahead, so every instance
  // completing it makes the same next one.
  const overdue = await create({
    ...draft,
    dueAt: '2000-01-01T09:00:00Z',
    timeZone: 'UTC',
    repeat: { kind: 'interval', every: 24, unit: 'hours' },
  });

  await request(`/api/todos/${overdue.id}/complete`, cookie, { revision: 0 });

  expect((await todos()).find((todo) => todo.series === overdue.id)).toMatchObject({
    id: occurrenceId(overdue.id, '2000-01-02T09:00:00.000Z'),
    dueAt: '2000-01-02T09:00:00.000Z',
    createdAt: overdue.createdAt,
    updatedAt: overdue.createdAt,
  });
});

it('a repeating to-do moved earlier and completed still goes on to its next date', async () => {
  const { app, request, cookie, create } = await fixture();
  const repeat = { kind: 'weekly' as const, days: [1, 4], times: ['09:00'] };
  const todos = async () => (await app.dashboard()).todos ?? [];

  const monday = await create({
    ...draft,
    dueAt: '2099-01-05T09:00:00Z',
    timeZone: 'UTC',
    repeat,
  });

  await request(`/api/todos/${monday.id}/complete`, cookie, { revision: 0 });

  const thursday = (await todos()).find((todo) => !todo.completedAt);

  expect(thursday?.dueAt).toBe('2099-01-08T09:00:00.000Z');

  // Thursday's occurrence moves to Tuesday, so the date after it is Thursday again.
  const moved = await request(`/api/todos/${thursday?.id}/edit`, cookie, {
    title: thursday?.title,
    notes: thursday?.notes,
    dueAt: '2099-01-06T09:00:00Z',
    timeZone: 'UTC',
    repeat,
    revision: thursday?.revision,
  });

  expect(moved.status).toBe(200);
  await request(`/api/todos/${thursday?.id}/complete`, cookie, {
    revision: (thursday?.revision ?? -1) + 1,
  });

  const next = (await todos()).filter((todo) => !todo.completedAt);

  expect(next).toHaveLength(1);
  expect(next[0]).toMatchObject({ series: monday.id, dueAt: '2099-01-08T09:00:00.000Z' });
  expect(next[0]?.id).not.toBe(thursday?.id);
});

it('reorders and deletes to-dos in the owner list', async () => {
  const { app, request, cookie, create } = await fixture();
  const first = await create({ ...draft, title: 'First' });
  const second = await create({ ...draft, title: 'Second' });
  const third = await create({ ...draft, title: 'Third' });
  const titles = async () => ((await app.dashboard()).todos ?? []).map((todo) => todo.title);

  expect(await titles()).toEqual(['First', 'Second', 'Third']);

  const moved = await request(`/api/todos/${third.id}/move`, cookie, { beforeId: first.id });

  expect(moved.status).toBe(200);
  expect(((await moved.json()) as Todo[]).map((todo) => todo.title)).toEqual([
    'Third',
    'First',
    'Second',
  ]);
  expect((await request(`/api/todos/${first.id}/move`, cookie, { beforeId: null })).status).toBe(
    200,
  );
  expect(await titles()).toEqual(['Third', 'Second', 'First']);
  expect(
    (await request(`/api/todos/${first.id}/move`, cookie, { beforeId: first.id })).status,
  ).toBe(400);
  expect(
    (await request(`/api/todos/${first.id}/move`, cookie, { beforeId: '__proto__' })).status,
  ).toBe(400);
  expect((await request(`/api/todos/${second.id}/delete`, cookie, { revision: 1 })).status).toBe(
    409,
  );
  expect((await request(`/api/todos/${second.id}/delete`, cookie, { revision: 0 })).status).toBe(
    200,
  );
  expect(await titles()).toEqual(['Third', 'First']);
});

type Started = { todo: Todo; key: string };

type Fixture = Awaited<ReturnType<typeof fixture>>;

const press = ({ request, cookie }: Fixture, todo: Pick<Todo, 'id' | 'revision'>) =>
  request(`/api/todos/${todo.id}/start`, cookie, { revision: todo.revision });

// Every request the model is sent, each as one string.
const modelRequests = ({ models }: Fixture) => {
  const seen: string[] = [];

  models.faux.setResponses(
    Array.from({ length: 20 }, () => (context: unknown) => {
      seen.push(JSON.stringify(context));

      return fauxAssistantMessage('Fixture response. No external action was taken.');
    }),
  );

  return seen;
};

const changeStored = (app: Fixture['app'], id: string, change: (todo: Todo) => void) =>
  app.root.commit(async (tx) => {
    const stored = (await tx.doc(TodoListDoc, app.root.id)).todos[id];

    if (stored) change(stored);
  }, BACKGROUND_CONTEXT);

const TASK = 'task-12345678-1234-4234-8234-123456789abc';

it('Start as workflow still hands an open to-do to the Board once, without running it', async () => {
  const started = await fixture();
  const { app, models, request, cookie, create } = started;
  const todo = await create({ ...draft, project: '/work/app' });
  const path = `/api/todos/${todo.id}/start`;

  expect((await request(path, cookie, { revision: 0, board: false })).status).toBe(400);

  const statuses = await Promise.all(
    [0, 1].map(async () => (await request(path, cookie, { revision: 0, board: true })).status),
  );

  expect(statuses.toSorted()).toEqual([200, 409]);

  const [task] = (await app.dashboard()).localTasks ?? [];

  expect(task).toMatchObject({ title: todo.title, body: todo.notes, planning: 'backlog' });
  expect(task).not.toHaveProperty('repository');
  expect((await app.dashboard()).todos?.[0]).toMatchObject({ workflow: task?.id, revision: 1 });
  expect((await request(path, cookie, { revision: 1, board: true })).status).toBe(409);
  expect((await app.dashboard()).localTasks).toHaveLength(1);
  expect([(await app.dashboard()).tickets, (await app.dashboard()).chats]).toEqual([[], []]);
  expect(models.faux.state.callCount).toBe(0);

  const done = await create();

  await request(`/api/todos/${done.id}/complete`, cookie, { revision: 0 });
  expect(
    (await request(`/api/todos/${done.id}/start`, cookie, { revision: 1, board: true })).status,
  ).toBe(409);
});

it('Start chat sends the title and notes once, as the first message of a chat linked to it', async () => {
  const started = await fixture();
  const { app, create, owner } = started;
  const seen = modelRequests(started);
  const todo = await create();
  const response = await press(started, todo);

  expect(response.status).toBe(200);

  const { todo: after, key }: Started = await response.json();

  expect(key).toStartWith('chat-');
  expect(after).toMatchObject({ conversationKeys: [key], revision: 1 });
  await settleChat(app, key);
  expect(seen).toHaveLength(1);
  expect(seen[0]).toContain(draft.title);
  expect(seen[0]?.split(draft.notes)).toHaveLength(2);
  // The planning context still names the to-do, for the agent to read again when it asks.
  expect(await app.planning.readPlanning(key, owner)).toMatchObject({ todos: [{ id: todo.id }] });

  // A second press from the same revision makes nothing; one from the new revision answers the chat.
  expect((await press(started, todo)).status).toBe(409);

  const again = await press(started, after);

  expect(again.status).toBe(200);
  expect(((await again.json()) as Started).key).toBe(key);
  expect((await app.dashboard()).chats).toHaveLength(1);
});

it('two presses of Start at once make one chat', async () => {
  const started = await fixture();
  const todo = await started.create();

  const statuses = await Promise.all([0, 1].map(async () => (await press(started, todo)).status));

  expect(statuses.toSorted()).toEqual([200, 409]);
  expect((await started.app.dashboard()).chats).toHaveLength(1);
});

it("Start runs the to-do's ticket by Jira's rule, on the model and effort chosen", async () => {
  const assigned = [{ key: 'PROJ-7', summary: 'Fix the login', description: 'From Jira.' }];
  const started = await fixture({ assigned });
  const { app, create, owner } = started;
  const seen = modelRequests(started);
  const model = { provider: 'fixture', modelId: 'fixture', thinkingLevel: 'high' as const };
  const unassigned = await create({ ...draft, ticket: 'PROJ-8' });
  const refused = await press(started, unassigned);

  expect(refused.status).toBe(400);
  expect(await refused.json()).toEqual({
    code: 'invalid-request',
    error: 'This ticket is no longer assigned to you in In Progress. Refresh assigned tickets.',
  });

  // A chat linked by hand comes along, idle, and doesn't count as the ticket's work going.
  const chat = await app.chats.createChat({ content: 'Hi.', mode: 'folder' }, owner);

  await settleChat(app, chat.key);

  const todo = await create({
    ...draft,
    ticket: 'PROJ-7',
    conversationKeys: [chat.key],
    start: { model },
  });

  const response = await press(started, todo);

  expect(response.status).toBe(200);

  const { todo: after, key }: Started = await response.json();

  expect(key).toBe('PROJ-7');
  expect(after).toMatchObject({ conversationKeys: [chat.key, 'PROJ-7'], revision: 1 });

  const id = (await app.harness.snapshot(BoardDoc, app.root.id, BACKGROUND_CONTEXT))?.tickets[key];
  const agent = id && (await app.harness.snapshot(AgentDoc, id, BACKGROUND_CONTEXT));

  expect(agent).toMatchObject({ thinkingLevel: 'high' });
  await settleChat(app, key);

  // The run starts from Jira's text; the to-do's notes are in its planning context to read.
  const run = seen.filter((request) => request.includes('From Jira.'));

  expect(run).toHaveLength(1);
  expect(run[0]).toContain('planning_context');
  expect(seen.join('\n')).not.toContain(draft.notes);
  expect(await app.planning.readPlanning(key, owner)).toMatchObject({ todos: [{ id: todo.id }] });

  const again = await press(started, after);

  expect(((await again.json()) as Started).key).toBe('PROJ-7');
  expect((await app.dashboard()).tickets.map((ticket) => ticket.key)).toEqual(['PROJ-7']);
});

it('Start in a project makes its Board task once and runs it there', async () => {
  const project = await realpath(await mkdtemp(join(tmpdir(), 'todo-start-')));

  cleanups.push(() => rm(project, { recursive: true, force: true }));

  const started = await fixture({ workspace: project });
  const { app, create } = started;
  const seen = modelRequests(started);
  const elsewhere = await create({ ...draft, project: '/nowhere/at/all' });
  const refused = await press(started, elsewhere);

  expect(refused.status).toBe(400);
  expect(await refused.json()).toEqual({
    code: 'invalid-request',
    error: "This to-do's project isn't a project here. Choose another project.",
  });

  const todo = await create({ ...draft, project });
  const response = await press(started, todo);

  expect(response.status).toBe(200);

  const { todo: after, key }: Started = await response.json();

  expect(after).toMatchObject({ workflow: key, revision: 1 });
  expect((await app.dashboard()).localTasks).toEqual([
    expect.objectContaining({
      id: key,
      title: draft.title,
      body: draft.notes,
      repository: project,
      planning: 'ready',
      ticketKey: key,
    }),
  ]);
  expect((await press(started, todo)).status).toBe(409);
  expect(((await (await press(started, after)).json()) as Started).key).toBe(key);
  expect((await app.dashboard()).localTasks).toHaveLength(1);
  await settleChat(app, key);
  // The notes are the task's description, which its run starts from once.
  expect(seen).toHaveLength(1);
  expect(seen[0]?.split(draft.notes)).toHaveLength(2);
});

it('a to-do that made a Board task before starts that task rather than another', async () => {
  const started = await fixture();
  const { app, create, owner } = started;
  const todo = await create();

  const task = await app.localTasks.createLocalTask(
    { title: todo.title, body: todo.notes, planning: 'backlog' },
    owner,
  );

  await changeStored(app, todo.id, (stored) => {
    stored.workflow = task.id;
  });

  const response = await press(started, todo);

  expect(response.status).toBe(200);
  expect(((await response.json()) as Started).key).toBe(task.id);
  expect((await app.dashboard()).localTasks).toEqual([
    expect.objectContaining({ id: task.id, ticketKey: task.id }),
  ]);
  expect((await app.dashboard()).chats).toEqual([]);
  await settleChat(app, task.id);
});

it('Start refuses with a reason, and a refusal starts nothing', async () => {
  const started = await fixture();
  const { app, models, request, cookie, create } = started;
  const done = await create();

  await request(`/api/todos/${done.id}/complete`, cookie, { revision: 0 });

  const completed = await press(started, { ...done, revision: 1 });

  expect(completed.status).toBe(400);
  expect(await completed.json()).toEqual({
    code: 'invalid-request',
    error: 'Reopen this to-do before starting it.',
  });

  const long = await create({ ...draft, notes: 'a'.repeat(20_000) });
  const tooLong = await press(started, long);

  expect(tooLong.status).toBe(400);
  expect((await tooLong.json()).error).toContain('20000 characters');
  expect((await press(started, { ...long, revision: 5 })).status).toBe(409);

  const remote = await create();

  await changeStored(app, remote.id, (stored) => {
    stored.workflow = TASK;
    stored.workflowOn = 'https://cake.example';
  });
  expect((await press(started, remote)).status).toBe(400);

  const dashboard = await app.dashboard();

  expect([dashboard.tickets, dashboard.chats, dashboard.localTasks]).toEqual([[], [], []]);
  expect(models.faux.state.callCount).toBe(0);
});

it('making, editing, linking, moving, dating and completing a to-do start nothing and keep its Start', async () => {
  const { app, models, request, cookie, create, owner } = await fixture();
  const model = { provider: 'fixture', modelId: 'fixture' };
  const fields = { ticket: 'PROJ-7', project: '/work/app', start: { workflow: 'build', model } };
  const repeat = { kind: 'weekly' as const, days: [1], times: ['09:00'] };
  const dated = { dueAt: '2099-01-05T09:00:00.000Z', timeZone: 'UTC', repeat };
  const todo = await create({ ...draft, ...fields, ...dated });
  const path = `/api/todos/${todo.id}`;

  expect(todo).toMatchObject(fields);

  const edited = await request(`${path}/edit`, cookie, {
    ...draft,
    ...fields,
    ...dated,
    title: 'Water the ferns',
    conversationKeys: ['PROJ-9'],
    revision: 0,
  });

  expect(await edited.json()).toMatchObject({ ...fields, conversationKeys: ['PROJ-9'] });
  await app.root.commit(
    (tx) => linkTodoConversation(tx, app.root.id, todo.id, owner, 'PROJ-10'),
    BACKGROUND_CONTEXT,
  );
  expect((await request(`${path}/move`, cookie, { beforeId: null })).status).toBe(200);
  expect((await request(`${path}/complete`, cookie, { revision: 2 })).status).toBe(200);
  expect((await request(`${path}/reopen`, cookie, { revision: 3 })).status).toBe(200);

  const todos = (await app.dashboard()).todos ?? [];
  const next = todos.find((item) => item.id === occurrenceId(todo.id, '2099-01-12T09:00:00.000Z'));

  expect(todos.find((item) => item.id === todo.id)).toMatchObject({
    ...fields,
    conversationKeys: ['PROJ-9', 'PROJ-10'],
    revision: 4,
  });
  expect(next).toMatchObject({ ...fields, series: todo.id });

  const dashboard = await app.dashboard();

  expect([dashboard.tickets, dashboard.chats, dashboard.localTasks]).toEqual([[], [], []]);
  expect(models.faux.state.callCount).toBe(0);

  // A start with nothing chosen is none.
  const cleared = await request(`${path}/edit`, cookie, { ...draft, start: {}, revision: 4 });

  expect(await cleared.json()).not.toHaveProperty('start');
});

it('a run linked to a completed or deleted to-do skips with its reason', async () => {
  const { app, request, cookie, create, owner } = await fixture();
  const todo = await create();

  const cron = await app.crons.createCron(
    {
      name: 'Plant care',
      prompt: 'Remind me about the plants.',
      schedule: { kind: 'weekly', days: [1], times: ['09:00'] },
      timeZone: 'UTC',
      enabled: false,
      context: { todoIds: [todo.id] },
    },
    owner,
  );

  await request(`/api/todos/${todo.id}/complete`, cookie, { revision: 0 });
  await app.crons.runCron(cron.id);
  expect((await app.crons.listCrons())[0]?.runs[0]).toMatchObject({
    status: 'skipped',
    error: 'A linked to-do was completed, removed, or is unavailable.',
  });

  await request(`/api/todos/${todo.id}/delete`, cookie, { revision: 1 });
  await app.crons.runCron(cron.id);
  expect((await app.crons.listCrons())[0]?.runs[0]).toMatchObject({ status: 'skipped' });
  expect((await app.dashboard()).chats).toEqual([]);
});

it('lists open to-dos, pages completed ones newest first, and finds any by id until deleted', async () => {
  const { request, cookie, create } = await fixture();
  const open1 = await create({ ...draft, title: 'Book the hall' });
  const done: Todo[] = [];

  for (const title of ['Order flowers', 'Send invites', 'Pay deposit']) {
    const made = await create({ ...draft, title });

    done.push(
      await (
        await request(`/api/todos/${made.id}/complete`, cookie, { revision: made.revision })
      ).json(),
    );
  }

  const deleted = done.pop();

  if (!deleted) throw new Error('No to-do was completed.');

  expect(
    (await request(`/api/todos/${deleted.id}/delete`, cookie, { revision: deleted.revision }))
      .status,
  ).toBe(200);

  const listed: Todo[] = await (await request('/api/todos', cookie)).json();

  expect(listed.map((todo) => todo.id)).toEqual([open1.id]);

  const pages: string[] = [];
  let cursor = '';

  for (let round = 0; round < 4; round++) {
    const answer = await request(
      `/api/todos/done?limit=1${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`,
      cookie,
    );

    expect(answer.status).toBe(200);

    const page: { items: Todo[]; total: number; next?: string } = await answer.json();

    expect(page.total).toBe(2);
    pages.push(...page.items.map((todo) => todo.id));

    if (!page.next) break;

    cursor = page.next;
  }

  // The latest completed first.
  expect(pages).toEqual(done.map((todo) => todo.id).toReversed());

  const ids = [open1.id, ...done.map((todo) => todo.id), deleted.id];

  const found = await request(
    `/api/todos/lookup?${ids.map((id) => `ids=${id}`).join('&')}`,
    cookie,
  );

  expect(((await found.json()) as { items: Todo[] }).items.map((todo) => todo.id).sort()).toEqual(
    [open1.id, ...done.map((todo) => todo.id)].sort(),
  );
  expect((await request('/api/todos/done')).status).toBe(401);
  expect((await request(`/api/todos/lookup?ids=${open1.id}`)).status).toBe(401);
  expect((await request('/api/todos/lookup', cookie)).status).toBe(400);
  expect((await request('/api/todos?done=1', cookie)).status).toBe(400);
});
