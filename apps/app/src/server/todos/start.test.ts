import { afterEach, expect, it } from 'bun:test';
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { AgentDoc } from '@earendil-works/pi-durable';
import type { Todo } from '@visor/shared/todo-list';
import { SHIPPED_WORKFLOWS } from '@visor/shared/workflow-config';

import { setArchived } from '@/server/archive/archive';
import { createLinkedRecords } from '@/server/planning/linked-records';
import { settleChat } from '@/server/runtime/application.fixture';
import { BoardDoc, ItemDoc } from '@/server/workflow/documents';

import { linkTodoConversation } from './actions';
import { occurrenceId } from './completion';
import { TodoListDoc } from './documents';
import { createTodoStart } from './start';
import {
  changeStored,
  cleanups,
  closeTodos,
  draft,
  fixture,
  modelRequests,
  press,
  pressFailing,
  type Started,
  TASK,
} from './todos.fixture';

afterEach(closeTodos);

// This instance's address, as a sync round names it.
const SELF = 'https://visor.example.test';

// Every conversation the app has made, finished or not.
const keysOf = async (app: Awaited<ReturnType<typeof fixture>>['app']) =>
  Object.keys(
    (await app.harness.snapshot(BoardDoc, app.root.id, BACKGROUND_CONTEXT))?.tickets ?? {},
  );

it("an older page's press, or one for the old Start as workflow, is refused and makes nothing", async () => {
  const started = await fixture();
  const { app, models, request, cookie, create } = started;
  const todo = await create({ ...draft, project: '/work/app' });
  const path = `/api/todos/${todo.id}/start`;

  for (const body of [{ revision: 0 }, { revision: 0, action: 'board' }]) {
    const refused = await request(path, cookie, body);

    expect(refused.status).toBe(400);
    expect((await refused.json()).error).toBe(
      'This page is older than Visor. Reload Visor, then press Start again.',
    );
  }

  expect((await app.dashboard()).localTasks).toEqual([]);
  expect(models.faux.state.callCount).toBe(0);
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
  expect(after).toMatchObject({ conversationKeys: [key], started: [{ key }], revision: 1 });
  await settleChat(app, key);
  expect(seen).toHaveLength(1);
  expect(seen[0]).toContain(draft.title);
  expect(seen[0]?.split(draft.notes)).toHaveLength(2);
  // The planning context still names the todo, for the agent to read again when it asks.
  expect(await app.planning.readPlanning(key, owner)).toMatchObject({ todos: [{ id: todo.id }] });

  // A second press from the same revision makes nothing; one from the new revision answers the chat.
  expect((await press(started, todo)).status).toBe(409);

  const again = await press(started, after);

  expect(again.status).toBe(200);
  expect(((await again.json()) as Started).key).toBe(key);
  expect((await app.dashboard()).chats).toHaveLength(1);

  // How every open todo's work stands, at once, and one by one.
  const other = await create({ title: 'Call Sam', notes: '' });
  const going = { state: 'in-progress', key };

  expect(await (await started.request('/api/todos/progress', started.cookie)).json()).toEqual({
    items: { [todo.id]: going, [other.id]: { state: 'not-started' } },
  });
  expect(
    await (await started.request(`/api/todos/${todo.id}/progress`, started.cookie)).json(),
  ).toEqual(going);
});

it('two presses of Start at once make one chat', async () => {
  const started = await fixture();
  const todo = await started.create();

  const statuses = await Promise.all([0, 1].map(async () => (await press(started, todo)).status));

  expect(statuses.toSorted()).toEqual([200, 409]);
  expect((await started.app.dashboard()).chats).toHaveLength(1);
});

it("Start runs the todo's ticket by Jira's rule, on the model and effort chosen", async () => {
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
  expect(after).toMatchObject({
    conversationKeys: [chat.key, 'PROJ-7'],
    started: [{ key: 'PROJ-7' }],
    revision: 1,
  });

  const id = (await app.harness.snapshot(BoardDoc, app.root.id, BACKGROUND_CONTEXT))?.tickets[key];
  const agent = id && (await app.harness.snapshot(AgentDoc, id, BACKGROUND_CONTEXT));

  expect(agent).toMatchObject({ thinkingLevel: 'high' });
  await settleChat(app, key);

  // The run starts from Jira's text; the todo's notes are in its planning context to read.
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
    error: "This todo's project isn't a project here. Choose another project.",
  });

  const todo = await create({ ...draft, project });
  const response = await press(started, todo);

  expect(response.status).toBe(200);

  const { todo: after, key }: Started = await response.json();

  expect(after).toMatchObject({ workflow: key, started: [{ key }], revision: 1 });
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

it('a todo that made a Board task before starts that task rather than another', async () => {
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
    error: 'Reopen this todo before starting it.',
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

it('making, editing, linking, moving, dating and completing a todo start nothing and keep its Start', async () => {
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

// A project folder of its own, so a Start in it never touches the machine's temp folder.
const projectFolder = async () => {
  const project = await realpath(await mkdtemp(join(tmpdir(), 'todo-start-')));

  cleanups.push(() => rm(project, { recursive: true, force: true }));

  return project;
};

const itemOf = async (app: Awaited<ReturnType<typeof fixture>>['app'], key: string) => {
  const id = (await app.harness.snapshot(BoardDoc, app.root.id, BACKGROUND_CONTEXT))?.tickets[key];

  return id ? (await app.harness.snapshot(ItemDoc, id, BACKGROUND_CONTEXT))?.item : undefined;
};

it('Start refuses a workflow or model this instance lacks, and makes nothing', async () => {
  const project = await projectFolder();
  const started = await fixture({ workspace: project });
  const { app, models, create } = started;
  const unknown = await create({ ...draft, project, start: { workflow: 'nope' } });
  const refused = await press(started, unknown);

  expect(refused.status).toBe(400);
  expect((await refused.json()).error).toBe(
    "This todo's workflow isn't on this instance. Choose another workflow.",
  );

  const model = { provider: 'nowhere', modelId: 'nothing' };
  const unusable = await press(started, await create({ ...draft, start: { model } }));

  expect(unusable.status).toBe(400);
  expect((await unusable.json()).error).toContain("isn't signed in");

  const dashboard = await app.dashboard();

  expect([dashboard.tickets, dashboard.chats, dashboard.localTasks]).toEqual([[], [], []]);
  expect(models.faux.state.callCount).toBe(0);
});

it('Start on the default workflow runs the default, whatever the project follows', async () => {
  const project = await projectFolder();
  const started = await fixture({ workspace: project });
  const { app, create } = started;
  const [named] = SHIPPED_WORKFLOWS;

  await app.projects.editProject({
    path: project,
    name: 'Site',
    color: 'default',
    icon: 'auto',
    workflow: named?.id,
  });

  const own = await press(started, await create({ ...draft, project }));
  const chosen = await create({ ...draft, project, start: { workflow: 'default' } });
  const fallback = await press(started, chosen);

  expect((await itemOf(app, ((await own.json()) as Started).key))?.workflow).toBe(named?.id);

  const { key }: Started = await fallback.json();

  expect(await itemOf(app, key)).not.toHaveProperty('workflow');
  await settleChat(app, key);
});

it("a repeating todo's next occurrence starts work of its own", async () => {
  const started = await fixture();
  const { app, request, cookie, create } = started;
  const repeat = { kind: 'weekly' as const, days: [1], times: ['09:00'] };
  const todo = await create({ ...draft, dueAt: '2099-01-05T09:00:00Z', timeZone: 'UTC', repeat });
  const first: Started = await (await press(started, todo)).json();

  await settleChat(app, first.key);
  await request(`/api/todos/${todo.id}/complete`, cookie, { revision: first.todo.revision });

  const next = (await app.dashboard()).todos?.find(
    (item) => item.id === occurrenceId(todo.id, '2099-01-12T09:00:00.000Z'),
  );

  expect(next).toMatchObject({ conversationKeys: [first.key] });
  expect(next).not.toHaveProperty('started');

  const second: Started = await (await press(started, next ?? todo)).json();

  expect(second.key).not.toBe(first.key);
  expect((await app.dashboard()).chats).toHaveLength(2);
  await settleChat(app, second.key);
});

it("Start reads a skill in text the owner wrote, and sends an agent's text word for word", async () => {
  const started = await fixture();
  const { app, request, cookie, create, owner, config } = started;
  const skill = join(config.skillsRoot, 'tidy');

  await mkdir(skill, { recursive: true });
  await writeFile(
    join(skill, 'SKILL.md'),
    '---\nname: tidy\ndescription: Use tidy to tidy.\n---\n\nTidy every file you touch.\n',
  );

  const text = { title: '/skill:tidy the desk', notes: 'Look first. @workflow:research-only' };
  const mine = await create(text);
  const agents = await app.todos.createTodo(text, owner);

  expect(mine).toMatchObject({ ownerWrote: true });
  expect(agents).not.toHaveProperty('ownerWrote');

  const [owned, literal] = await Promise.all(
    [mine, agents].map(async (todo) => {
      const { key }: Started = await (await press(started, todo)).json();

      await settleChat(app, key);

      return itemOf(app, key);
    }),
  );

  // The owner's names the skill and the workflow; the agent's names neither, only says them.
  expect(owned?.description).toContain('Tidy every file you touch.');
  expect(owned?.workflow).toBe('research-only');
  expect(literal?.description).toBe(`${text.title}\n\n${text.notes}`);
  expect(literal).not.toHaveProperty('workflow');

  // Writing it back whole, as linking a chat does, keeps the text the agent's; rewriting it in the
  // app makes it the owner's.
  const current = (await app.todos.findTodos([agents.id], owner)).items[0];

  const write = (title: string) =>
    request(`/api/todos/${agents.id}/edit`, cookie, {
      ...text,
      title,
      revision: current?.revision,
    });

  expect(await (await write(text.title)).json()).not.toHaveProperty('ownerWrote');
  expect(
    await (
      await request(`/api/todos/${agents.id}/edit`, cookie, {
        ...text,
        title: 'Tidy the desk',
        revision: (current?.revision ?? 0) + 1,
      })
    ).json(),
  ).toMatchObject({ ownerWrote: true });
});

it('a todo whose Board task was deleted starts again by its links', async () => {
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
  await app.localTasks.deleteLocalTask(task.id, { revision: 0 });

  const response = await press(started, todo);

  expect(response.status).toBe(200);

  const restarted: Started = await response.json();

  expect(restarted.key).toStartWith('chat-');
  expect(restarted.todo).not.toHaveProperty('workflow');
  await settleChat(app, restarted.key);
});

it('a sign-out partway through a ticket Start answers as signed out', async () => {
  let signOut = async () => {};

  const started = await fixture({
    jira: async () => {
      await signOut();

      return [{ key: 'PROJ-7', summary: 'Fix the login', description: '' }];
    },
  });

  signOut = async () => {
    await started.request('/api/auth/sign-out', started.cookie, {});
  };

  const todo = await started.create({ ...draft, ticket: 'PROJ-7' });
  const response = await press(started, todo);

  expect(response.status).toBe(401);
  expect((await started.app.dashboard()).tickets).toEqual([]);
});

it('two presses at once make one Board task, and one ticket run', async () => {
  const project = await projectFolder();
  const assigned = [{ key: 'PROJ-7', summary: 'Fix the login', description: '' }];
  const started = await fixture({ workspace: project, assigned });
  const { app, create } = started;
  const both = (todo: Todo) => Promise.all([0, 1].map(async () => press(started, todo)));
  const staged = await create({ ...draft, project });

  expect((await both(staged)).map((response) => response.status).toSorted()).toEqual([200, 409]);
  expect((await app.dashboard()).localTasks).toHaveLength(1);

  // Both presses of a ticket may answer its run; there's only ever the one.
  const ticket = await create({ ...draft, ticket: 'PROJ-7' });

  await both(ticket);

  const tickets = (await app.dashboard()).tickets.map((item) => item.key);
  const linked = (await app.todos.findTodos([ticket.id], started.owner)).items[0];

  expect(tickets.filter((key) => key === 'PROJ-7')).toHaveLength(1);
  expect(linked).toMatchObject({ started: [{ key: 'PROJ-7' }] });
  expect(linked?.conversationKeys?.filter((key) => key === 'PROJ-7')).toHaveLength(1);

  for (const key of tickets) await settleChat(app, key);
});

it('the app keeps the instance chosen for a todo through create and edit', async () => {
  const { request, cookie, create } = await fixture();
  const start = { instance: 'https://cake.example', chat: true as const };
  const todo = await create({ ...draft, start });

  expect(todo.start).toEqual(start);

  const edited = await request(`/api/todos/${todo.id}/edit`, cookie, {
    ...draft,
    start: { ...start, workflow: 'build' },
    revision: 0,
  });

  expect((await edited.json()).start).toEqual({ ...start, workflow: 'build' });
});

it('a ticket started for another instance runs guarded, as Visor started it', async () => {
  const { app, owner } = await fixture();

  const ticket = await app.jira.createTicket(
    { key: 'PROJ-8', summary: 'Fix the login', description: '' },
    owner,
    'host',
    { peer: true },
  );

  const item = await itemOf(app, ticket.key);

  expect(item).toMatchObject({ guarded: true, origin: 'agent' });
  await settleChat(app, ticket.key);
});

it("an agent's todo stays its own through edits that leave its words alone", async () => {
  const { app, request, cookie, owner } = await fixture();

  const agents = await app.todos.createTodo(
    { title: '  Fix the login  ', notes: 'Check the form.  \r\nThen the API.\r\n' },
    owner,
  );

  // Stored as the app would store it.
  expect(agents).toMatchObject({
    title: 'Fix the login',
    notes: 'Check the form.  \nThen the API.\n',
  });

  const path = `/api/todos/${agents.id}`;
  const words = { title: 'Fix the login ', notes: 'Check the form.\nThen the API.' };

  const edits = [
    { ...words, dueAt: '2099-01-05T09:00:00Z', timeZone: 'UTC' },
    { ...words, conversationKeys: ['PROJ-9'] },
    { ...words, start: { chat: true } },
  ];

  for (const [revision, edit] of edits.entries()) {
    const response = await request(`${path}/edit`, cookie, { ...edit, revision });

    expect(await response.json()).not.toHaveProperty('ownerWrote');
  }

  await request(`${path}/move`, cookie, { beforeId: null });
  await request(`${path}/complete`, cookie, { revision: 3 });
  await request(`${path}/reopen`, cookie, { revision: 4 });
  expect((await app.todos.findTodos([agents.id], owner)).items[0]).not.toHaveProperty('ownerWrote');

  // An older copy stored padded, and with other line endings, reads the same.
  await changeStored(app, agents.id, (todo) => {
    todo.title = ' Fix the login\t';
    todo.notes = 'Check the form.\r\nThen the API.  ';
  });

  const padded = await request(`${path}/edit`, cookie, { ...words, revision: 5 });

  expect(await padded.json()).not.toHaveProperty('ownerWrote');

  const reworded = await request(`${path}/edit`, cookie, {
    ...words,
    title: 'Fix the login page',
    revision: 6,
  });

  expect(await reworded.json()).toMatchObject({ ownerWrote: true });
});

it('an archived chat counts as finished, and one that came back to life as going', async () => {
  const started = await fixture();
  const { app, create } = started;
  const todo = await create();
  const first: Started = await (await press(started, todo)).json();

  await settleChat(app, first.key);
  await setArchived(app.context, { key: first.key, archived: true });
  await app.conversations.message(first.key, 'And again.', 'followUp', 'again-1');
  await settleChat(app, first.key);
  expect(((await (await press(started, first.todo)).json()) as Started).key).toBe(first.key);

  await setArchived(app.context, { key: first.key, archived: true });

  const fresh: Started = await (await press(started, first.todo)).json();

  expect(fresh.key).not.toBe(first.key);
  await settleChat(app, fresh.key);
});

it("an agent's words stay its own through spacing the owner changes, and a reflow", async () => {
  const { app, request, cookie, owner } = await fixture();

  const agents = await app.todos.createTodo(
    { title: 'Fix the login', notes: 'Check the form, then the API.\nThen ship it.' },
    owner,
  );

  const spacings = [
    'Check the form, then the API.\n\nThen ship it.',
    '  Check the form, then the API.\n    Then ship it.',
    'Check the  form, then the API.\nThen ship it.',
    'Check the form,\nthen the API. Then\nship it.',
  ];

  for (const [revision, notes] of spacings.entries()) {
    const response = await request(`/api/todos/${agents.id}/edit`, cookie, {
      title: 'Fix  the login',
      notes,
      revision,
    });

    expect(await response.json()).not.toHaveProperty('ownerWrote');
  }
});

it('a full record of runs forgets the oldest finished one to make room for the next', async () => {
  const started = await fixture();
  const { app, create } = started;
  const todo = await create();
  const first: Started = await (await press(started, todo)).json();

  await settleChat(app, first.key);
  await setArchived(app.context, { key: first.key, archived: true });

  // 49 more, every one finished: none of them is on the board any more.
  const gone = Array.from(
    { length: 49 },
    (_, index) => `chat-00000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
  );

  await changeStored(app, todo.id, (stored) => {
    stored.started = [
      ...(stored.started ?? []),
      ...gone.map((key) => ({ key, at: '2026-11-17T00:00:00.000Z' })),
    ];
  });

  const next: Started = await (await press(started, first.todo)).json();
  const keys = (next.todo.started ?? []).map(({ key }) => key);

  expect(next.key).not.toBe(first.key);
  expect(keys).toHaveLength(50);
  expect(keys).not.toContain(first.key);
  expect(keys.at(-1)).toBe(next.key);
  await settleChat(app, next.key);
});

it("a todo in main's stored shape reads, edits, answers its progress and starts", async () => {
  const started = await fixture();
  const { app, request, cookie, owner } = started;
  const plain = 'todo-12345678-1234-4234-8234-123456789abc';
  const board = 'todo-12345678-1234-4234-8234-123456789abd';
  const at = '2026-11-01T09:00:00.000Z';

  // Main's shape: no `started` or `ownerWrote`; one Board task on another instance.
  await app.root.commit(async (tx) => {
    const doc = await tx.doc(TodoListDoc, app.root.id);

    doc.todos[plain] = {
      id: plain,
      title: 'Water the plants',
      notes: '',
      revision: 0,
      owner: { ...owner },
      createdAt: at,
      updatedAt: at,
    };
    doc.todos[board] = {
      ...doc.todos[plain],
      id: board,
      title: 'Ship the site',
      workflow: TASK,
      workflowOn: 'https://visor-mac.example.test',
    };
    doc.order.push(plain, board);
  }, BACKGROUND_CONTEXT);

  expect((await app.todos.listTodos(owner)).map(({ id }) => id)).toEqual([plain, board]);
  expect(await (await request('/api/todos/progress', cookie)).json()).toEqual({
    items: { [plain]: { state: 'not-started' }, [board]: { state: 'not-started' } },
  });

  const edited = await request(`/api/todos/${plain}/edit`, cookie, {
    title: 'Water the ferns',
    notes: '',
    revision: 0,
  });

  expect(edited.status).toBe(200);

  const run: Started = await (await press(started, await edited.json())).json();

  expect(run.todo).toMatchObject({ started: [{ key: run.key }] });
  expect((await press(started, { id: board, revision: 0 })).status).toBe(400);
  await settleChat(app, run.key);
});

it('a ticket start under way answers as going before its run lands', async () => {
  const assigned = [{ key: 'PROJ-7', summary: 'Fix the login', description: 'From Jira.' }];
  const { promise: read, resolve: answer } = Promise.withResolvers<void>();
  let reads = 0;

  const started = await fixture({
    jira: async () => {
      reads++;
      await read;

      return assigned;
    },
  });

  const todo = await started.create({ ...draft, ticket: 'PROJ-7' });
  const first = press(started, todo);

  while (!reads) await Bun.sleep(5);

  // Jira is still being read, and the press already counts as the todo's work going.
  expect(
    await (await started.request(`/api/todos/${todo.id}/progress`, started.cookie)).json(),
  ).toEqual({ state: 'in-progress', key: 'PROJ-7' });

  // A second press meanwhile answers that run and reads Jira no more.
  const second: Started = await (await press(started, todo)).json();

  expect(second.key).toBe('PROJ-7');
  expect(reads).toBe(1);

  answer();
  expect(((await (await first).json()) as Started).key).toBe('PROJ-7');
  expect(await keysOf(started.app)).toEqual(['PROJ-7']);
  await settleChat(started.app, 'PROJ-7');
});

it('a todo deleted here and brought back by sync answers the run Start made here', async () => {
  const started = await fixture();
  const { app, request, cookie, create, owner } = started;

  const records = createLinkedRecords({
    harness: () => app.harness,
    root: () => app.root,
    context: BACKGROUND_CONTEXT,
    owner,
  });

  const run: Started = await (await press(started, await create())).json();
  const [record] = await records.todos.read(SELF);

  const deleted = await request(`/api/todos/${run.todo.id}/delete`, cookie, {
    revision: run.todo.revision,
  });

  expect(deleted.status).toBe(200);

  // Another instance edited it after the delete, so its copy wins and brings it back.
  const later = new Date(Date.now() + 60_000).toISOString();

  if (!record?.value || typeof record.value !== 'object') throw new Error('Expected a record.');

  await records.todos.write(
    [{ ...record, at: Date.parse(later), value: { ...record.value, updatedAt: later } }],
    SELF,
  );

  const back = (await app.todos.listTodos(owner)).find(({ id }) => id === run.todo.id);

  expect(back?.started?.map(({ key }) => key)).toEqual([run.key]);
  expect(await (await request(`/api/todos/${run.todo.id}/progress`, cookie)).json()).toEqual({
    state: 'in-progress',
    key: run.key,
  });

  const before = await keysOf(app);
  const again: Started = await (await press(started, back ?? run.todo)).json();

  expect(again.key).toBe(run.key);
  expect(await keysOf(app)).toEqual(before);
  await settleChat(app, run.key);
});

const progressOf = async ({ request, cookie }: Awaited<ReturnType<typeof fixture>>, id: string) =>
  (await request(`/api/todos/${id}/progress`, cookie)).json();

it('a project start that fails before its run exists records no run, and Start still starts', async () => {
  const project = await projectFolder();
  const started = await fixture({ workspace: project });
  const todo = await started.create({ ...draft, project });

  await expect(pressFailing(started, todo)).rejects.toThrow('The fixture makes no work.');

  const [after] = await started.app.todos.listTodos(started.owner);

  expect(after).toHaveProperty('workflow');
  expect(after).not.toHaveProperty('started');
  expect(await progressOf(started, todo.id)).toEqual({ state: 'not-started' });

  const run: Started = await (await press(started, after ?? todo)).json();

  expect(run.key).toBe(after?.workflow ?? '');
  expect(run.todo.started?.map(({ key }) => key)).toEqual([run.key]);
  await settleChat(started.app, run.key);
});

it('a finished run reads as finished only while the board still has it', async () => {
  const project = await projectFolder();
  const assigned = [{ key: 'PROJ-7', summary: 'Fix the login', description: '' }];
  const started = await fixture({ workspace: project, assigned });
  const { app } = started;
  const ticket = await started.create({ ...draft, ticket: 'PROJ-7' });
  const staged = await started.create({ ...draft, project });
  const chat = await started.create();

  for (const todo of [ticket, staged, chat]) {
    const run: Started = await (await press(started, todo)).json();

    await settleChat(app, run.key);
    await setArchived(app.context, { key: run.key, archived: true });
    expect(await progressOf(started, todo.id)).toEqual({ state: 'finished', key: run.key });
  }

  // The ticket taken off the board, and the Board card deleted with its run: nothing to open.
  await app.chats.remove('PROJ-7');

  const [task] = (await app.dashboard()).localTasks ?? [];

  await app.localTasks.deleteLocalTask(task?.id ?? '', { revision: task?.revision ?? 0 });

  for (const todo of [ticket, staged])
    expect(await progressOf(started, todo.id)).toEqual({ state: 'not-started' });
});

it('an old Board card with no project runs as its card says, whatever project the todo links', async () => {
  const project = await projectFolder();
  const started = await fixture({ workspace: project });
  const { app, create, owner } = started;
  const todo = await create({ ...draft, project });

  const task = await app.localTasks.createLocalTask(
    { title: todo.title, body: todo.notes, planning: 'backlog' },
    owner,
  );

  await changeStored(app, todo.id, (stored) => {
    stored.workflow = task.id;
  });

  const run: Started = await (await press(started, todo)).json();

  expect(run.key).toBe(task.id);
  expect(await itemOf(app, run.key)).not.toHaveProperty('sourceRepo');
  await settleChat(app, run.key);
});

it('a full record of deleted todos makes room from finished runs, never one still going', async () => {
  const started = await fixture();
  const { app, request, cookie, create } = started;
  const going: Started = await (await press(started, await create())).json();

  const fake = (index: number) =>
    `todo-${String(index).padStart(8, '0')}-1234-4234-8234-123456789abc`;

  const at = '2026-11-17T00:00:00.000Z';

  await settleChat(app, going.key);

  // Its idle chat still counts as going; the 199 deleted after it ran chats long gone.
  await app.root.commit(async (tx) => {
    const doc = await tx.doc(TodoListDoc, app.root.id);

    doc.gone = Object.fromEntries([
      [fake(0), { started: [{ key: going.key, at }] }],
      ...Array.from({ length: 199 }, (_, index) => [
        fake(index + 1),
        { started: [{ key: `chat-${fake(index + 1).slice(5)}`, at }] },
      ]),
    ]);
  }, BACKGROUND_CONTEXT);

  const last: Started = await (await press(started, await create())).json();

  await settleChat(app, last.key);
  await request(`/api/todos/${last.todo.id}/delete`, cookie, { revision: last.todo.revision });

  const gone = Object.keys(
    (await app.harness.snapshot(TodoListDoc, app.root.id, BACKGROUND_CONTEXT))?.gone ?? {},
  );

  expect(gone).toHaveLength(200);
  expect(gone[0]).toBe(fake(0));
  expect(gone).not.toContain(fake(1));
  expect(gone.at(-1)).toBe(last.todo.id);

  // With the few oldest all still going, nothing goes: they move back, and the next delete looks
  // at others.
  await app.root.commit(async (tx) => {
    const doc = await tx.doc(TodoListDoc, app.root.id);

    doc.gone = Object.fromEntries(
      Array.from({ length: 200 }, (_, index) => [
        fake(index),
        { started: [{ key: index < 5 ? going.key : `chat-${fake(index).slice(5)}`, at }] },
      ]),
    );
  }, BACKGROUND_CONTEXT);

  const next: Started = await (await press(started, await create())).json();

  await settleChat(app, next.key);
  await request(`/api/todos/${next.todo.id}/delete`, cookie, { revision: next.todo.revision });

  const kept = Object.keys(
    (await app.harness.snapshot(TodoListDoc, app.root.id, BACKGROUND_CONTEXT))?.gone ?? {},
  );

  expect(kept).toHaveLength(201);
  expect(kept.slice(0, 1)).toEqual([fake(5)]);
  expect(kept.slice(-6)).toEqual([fake(0), fake(1), fake(2), fake(3), fake(4), next.todo.id]);
});

it("a ticket's run counts as its todo's work whoever started it, the Jira board too", async () => {
  const assigned = [{ key: 'PROJ-7', summary: 'Fix the login', description: '' }];
  const started = await fixture({ assigned });
  const { app, owner } = started;
  const todo = await started.create({ ...draft, ticket: 'PROJ-7' });

  await app.jira.createTicket(assigned[0] ?? { key: '', summary: '', description: '' }, owner);
  expect(await progressOf(started, todo.id)).toMatchObject({ key: 'PROJ-7' });
  expect((await progressOf(started, todo.id)).state).not.toBe('finished');
  expect((await progressOf(started, todo.id)).state).not.toBe('not-started');

  // A press answers that run, and makes no other.
  expect(((await (await press(started, todo)).json()) as Started).key).toBe('PROJ-7');
  expect(await keysOf(app)).toEqual(['PROJ-7']);

  await settleChat(app, 'PROJ-7');
  await setArchived(app.context, { key: 'PROJ-7', archived: true });
  expect(await progressOf(started, todo.id)).toEqual({ state: 'finished', key: 'PROJ-7' });
});

it('a start that failed after its run existed leaves the next press to answer that run', async () => {
  const project = await projectFolder();
  const assigned = [{ key: 'PROJ-7', summary: 'Fix the login', description: '' }];
  const started = await fixture({ workspace: project, assigned });
  const { app } = started;

  for (const input of [
    { ...draft, ticket: 'PROJ-7' },
    { ...draft, project },
  ]) {
    const todo = await started.create(input);

    await expect(pressFailing(started, todo, 'after')).rejects.toThrow(
      'The fixture makes no work.',
    );

    const made = await keysOf(app);
    const [after] = (await app.todos.findTodos([todo.id], started.owner)).items;
    const run = made.at(-1) ?? '';

    expect(after?.started ?? []).toEqual([]);
    expect(await progressOf(started, todo.id)).toMatchObject({ key: run });

    const next: Started = await (await press(started, after ?? todo)).json();

    expect(next.key).toBe(run);
    expect(await keysOf(app)).toEqual(made);
    await settleChat(app, run);
  }
});

it('a start that succeeded answers success even when where it stands cannot be read', async () => {
  const project = await projectFolder();
  const started = await fixture({ workspace: project });
  const { app, owner } = started;
  const todo = await started.create({ ...draft, project });

  const refuse = async (): Promise<never> => {
    throw new Error('Not in this test.');
  };

  let ran = false;

  // The app's harness, its reads failing once the run exists.
  const harness = new Proxy(app.harness, {
    get: (target, name) => {
      const value: unknown = Reflect.get(target, name, target);

      if (name === 'commit' && ran)
        return async () => {
          throw new Error('The read failed.');
        };

      return typeof value === 'function' ? value.bind(target) : value;
    },
  });

  const start = createTodoStart({
    harness: () => harness,
    root: () => app.root,
    context: BACKGROUND_CONTEXT,
    owner,
    readSettings: () => app.settings.read(),
    startChat: () => refuse,
    jira: { createTicket: refuse, readAssignedJiraTickets: refuse, readJiraBoard: refuse },
    startLocalTask: async (...args) => {
      const run = await app.localTasks.startLocalTask(...args);

      ran = true;

      return run;
    },
    agentFor: refuse,
  });

  const answer = await start.startTodo(todo.id, { revision: todo.revision, action: 'run' });

  expect(answer.progress).toEqual({ state: 'in-progress', key: answer.key });
  await settleChat(app, answer.key);
});
