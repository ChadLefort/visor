import { afterEach, expect, it, setSystemTime } from 'bun:test';

import type { Todo } from '@visor/shared/todos/todo-list';

import { closeTodos, draft, fixture } from './todos.fixture';

afterEach(async () => {
  setSystemTime();
  await closeTodos();
});

it('makes, lists and edits todos behind a session, a trusted origin and strict input', async () => {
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

  const edited = await request(`/api/todos/${todo.id}/edit`, cookie, { ...draft, revision: 0 });

  expect(edited.status).toBe(200);
  expect(await edited.json()).toEqual({
    ...draft,
    ownerWrote: true,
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

  expect(responses.map((response) => response.status).sort((a, b) => a - b)).toEqual([200, 409]);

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

it('completing a repeating todo adds its next occurrence once, however often it is completed', async () => {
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

  // oxlint-disable-next-line visor/comments -- recurrence dedupe rule across instances
  // Every instance that completes it makes the same next one, so sync sees only one.
  expect((await request(`/api/todos/${monthly.id}/reopen`, cookie, { revision: 1 })).status).toBe(
    200,
  );
  expect((await request(`/api/todos/${monthly.id}/complete`, cookie, { revision: 2 })).status).toBe(
    200,
  );

  const todos = async () => (await app.dashboard()).todos ?? [];
  const [advanced, ...more] = (await todos()).filter((todo) => todo.series === monthly.id);
  const nextId = advanced?.id;

  expect(more).toEqual([]);
  expect(advanced).toMatchObject({
    title: monthly.title,
    dueAt: '2099-02-28T14:00:00.000Z',
    series: monthly.id,
    revision: 0,
  });
  expect(advanced).not.toHaveProperty('completedAt');
  expect((await todos()).map((todo) => todo.id)).toEqual([nextId, monthly.id]);

  await request(`/api/todos/${nextId}/complete`, cookie, { revision: 0 });
  expect((await todos()).find((todo) => todo.dueAt === '2099-03-31T13:00:00.000Z')).toMatchObject({
    series: monthly.id,
  });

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
    dueAt: '2000-01-02T09:00:00.000Z',
    createdAt: overdue.createdAt,
    updatedAt: overdue.createdAt,
  });
});

it('a repeating todo moved earlier and completed still goes on to its next date', async () => {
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

it('reorders and deletes todos in the owner list', async () => {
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

it('a run linked to a completed or deleted todo skips with its reason', async () => {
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
    error: 'A linked todo was completed, removed, or is unavailable.',
  });

  await request(`/api/todos/${todo.id}/delete`, cookie, { revision: 1 });
  await app.crons.runCron(cron.id);
  expect((await app.crons.listCrons())[0]?.runs[0]).toMatchObject({ status: 'skipped' });
  expect((await app.dashboard()).chats).toEqual([]);
});

it('lists open todos, pages completed ones newest first, and finds any by id until deleted', async () => {
  const { request, cookie, create } = await fixture();
  const open1 = await create({ ...draft, title: 'Book the hall' });
  const done: Todo[] = [];

  for (const title of ['Order flowers', 'Send invites', 'Pay deposit']) {
    // Two finished in the same millisecond have no newest one.
    setSystemTime(Date.now() + 1000);

    const made = await create({ ...draft, title });

    done.push(
      await (
        await request(`/api/todos/${made.id}/complete`, cookie, { revision: made.revision })
      ).json(),
    );
  }

  const deleted = done.pop();

  if (!deleted) throw new Error('No todo was completed.');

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
