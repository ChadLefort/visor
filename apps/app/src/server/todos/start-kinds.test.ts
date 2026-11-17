// Start's three kinds, a chat, staged work in a project and a ticket's run, interleaved at random on
// one instance from a seed with edits, deletes, synced copies bringing a to-do back and starts that
// fail partway, with what must always hold checked after every step. A failure names the seed and
// the steps.
import { afterEach, expect, test } from 'bun:test';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { fauxAssistantMessage } from '@earendil-works/pi-ai/providers/faux';
import type { Todo } from '@visor/shared/todo-list';
import type { TodoEdit } from '@visor/shared/todo-requests';
import { isActiveTicket } from '@visor/shared/types';

import { setArchived } from '@/server/archive/archive';
import type { SyncRecord } from '@/server/link/record-store';
import { createLinkedRecords } from '@/server/planning/linked-records';
import type { Application } from '@/server/runtime/application';
import { settleChat } from '@/server/runtime/application.fixture';
import { BoardDoc } from '@/server/workflow/documents';

import { cleanups, closeTodos, type Fixture, fixture, pressFailing } from './todos.fixture';

afterEach(closeTodos);

// This instance's address, as a sync round names it.
const SELF = 'https://visor.example.test';

/** Mulberry32: the same steps from the same seed on every machine. */
const random = (seed: number) => {
  let state = seed >>> 0;

  return () => {
    state = (state + 0x6d2b79f5) >>> 0;

    let t = state;

    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);

    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

/** A to-do's words as the owner reads them, whatever their spacing. */
const words = (todo: Pick<Todo, 'title' | 'notes'>) =>
  `${todo.title.replace(/\s+/g, ' ').trim()}\n${todo.notes.replace(/\s+/g, ' ').trim()}`;

/**
 * The conversations still going on an instance, as its dashboard shows them: not archived and not
 * finished. A finished run the owner hasn't looked at yet waits on them, but it's done.
 */
const goingOn = async (app: Application) => {
  const dashboard = await app.dashboard();

  return new Set(
    [...(dashboard.chats ?? []), ...dashboard.tickets].flatMap((row) =>
      !row.archivedAt && isActiveTicket(row) ? [row.key] : [],
    ),
  );
};

/** Every conversation an instance has made, finished or not. */
const keysOn = async (app: Application) =>
  Object.keys(
    (await app.harness.snapshot(BoardDoc, app.root.id, BACKGROUND_CONTEXT))?.tickets ?? {},
  );

type Step =
  | { do: 'press' | 'delete'; todo: number }
  | { do: 'fail'; todo: number; after: boolean }
  | { do: 'retry' | 'return' }
  | { do: 'edit'; todo: number; field: 'title' | 'notes' | 'date' | 'links' }
  | { do: 'settle' | 'archive' | 'revive'; run: number }
  | { do: 'complete'; todo: number };

type Run = { key: string; todo: string };

type World = {
  app: Fixture;
  series: string[];
  runs: Run[];
  known: Set<string>;
  last?: Pick<Todo, 'id' | 'revision'>;
  wrote: Map<string, Set<string>>;
  revived: number;
  seen: Map<string, number>;
  records: ReturnType<typeof createLinkedRecords>;
  /** The last record of each to-do deleted, which a synced copy may bring back. */
  deleted: SyncRecord[];
  /** To-dos deleted and not back, whose runs no progress answers for. */
  away: Set<string>;
};

class Broken extends Error {}

const fail = (message: string): never => {
  throw new Broken(message);
};

const FIELDS = ['title', 'notes', 'date', 'links'] as const;

const generate = (seed: number, count: number): Step[] => {
  const next = random(seed);
  const pick = (n: number) => Math.floor(next() * n);

  return Array.from({ length: count }, (): Step => {
    const roll = pick(100);

    if (roll < 26) return { do: 'press', todo: pick(3) };

    if (roll < 36) return { do: 'fail', todo: pick(3), after: pick(3) > 0 };

    if (roll < 41) return { do: 'retry' };

    if (roll < 55) return { do: 'edit', todo: pick(3), field: FIELDS[pick(4)] ?? 'title' };

    if (roll < 60) return { do: 'delete', todo: pick(3) };

    if (roll < 66) return { do: 'return' };

    if (roll < 74) return { do: 'settle', run: pick(64) };

    if (roll < 84) return { do: 'archive', run: pick(64) };

    if (roll < 92) return { do: 'revive', run: pick(64) };

    return { do: 'complete', todo: pick(3) };
  });
};

const count = (world: World, outcome: string) =>
  world.seen.set(outcome, (world.seen.get(outcome) ?? 0) + 1);

const wroteOn = (world: World, id: string) => {
  const set = world.wrote.get(id) ?? new Set<string>();

  world.wrote.set(id, set);

  return set;
};

const openCopy = async (world: World, index: number) =>
  (await world.app.app.todos.listTodos(world.app.owner)).find(
    (todo) => (todo.series ?? todo.id) === world.series[index % world.series.length],
  );

const editOf = (todo: Todo): TodoEdit => ({
  title: todo.title,
  notes: todo.notes,
  revision: todo.revision,
  ...(todo.dueAt ? { dueAt: todo.dueAt } : {}),
  ...(todo.timeZone ? { timeZone: todo.timeZone } : {}),
  ...(todo.repeat ? { repeat: todo.repeat } : {}),
  ...(todo.conversationKeys?.length ? { conversationKeys: todo.conversationKeys } : {}),
  ...(todo.urls?.length ? { urls: todo.urls } : {}),
  ...(todo.ticket ? { ticket: todo.ticket } : {}),
  ...(todo.project ? { project: todo.project } : {}),
});

const call = async (world: World, path: string, input?: unknown) => {
  const response = await world.app.request(`/api/todos/${path}`, world.app.cookie, input);

  return { ok: response.ok, body: await response.json() };
};

const edit = async (world: World, step: Extract<Step, { do: 'edit' }>, at: number) => {
  const todo = await openCopy(world, step.todo);

  if (!todo) return;

  const base = editOf(todo);
  const day = 24 * 60 * 60_000;

  const changed: TodoEdit =
    step.field === 'title'
      ? { ...base, title: `${todo.title.split(' #')[0]} #${at}` }
      : step.field === 'notes'
        ? { ...base, notes: `Notes ${at}` }
        : step.field === 'date'
          ? {
              ...base,
              dueAt: new Date(
                Date.parse(todo.dueAt ?? '2026-12-01T09:00:00.000Z') + day,
              ).toISOString(),
            }
          : { ...base, urls: todo.urls?.length ? [] : [`https://example.test/${at}`] };

  const after = await call(world, `${todo.id}/edit`, changed);

  if (after.ok && words(after.body) !== words(todo)) wroteOn(world, todo.id).add(words(after.body));
};

// A press of Start, or one that fails before or after its run exists, and the runs of its to-do
// going before it.
const press = async (
  world: World,
  todo: Pick<Todo, 'id' | 'revision'>,
  failing?: 'before' | 'after',
) => {
  const live = await goingOn(world.app.app);
  const before = world.runs.filter((run) => run.todo === todo.id && live.has(run.key));

  world.last = { id: todo.id, revision: todo.revision };

  if (failing) {
    const failed = await pressFailing(world.app, todo, failing).then(
      () => false,
      () => true,
    );

    count(world, failed ? `start failed ${failing}` : 'failing start answered');

    return { id: todo.id, failing, before };
  }

  const answer = await call(world, `${todo.id}/start`, { revision: todo.revision, action: 'run' });

  count(world, answer.ok ? 'press answered' : 'press refused');

  return { id: todo.id, failing, before };
};

// Deleted here, its record kept as a synced copy from another instance would bring it back.
const remove = async (world: World, index: number) => {
  const todo = await openCopy(world, index);

  if (!todo) return;

  const record = (await world.records.todos.read(SELF)).find(({ id }) => id === todo.id);
  const answer = await call(world, `${todo.id}/delete`, { revision: todo.revision });

  if (!answer.ok || !record) return;

  world.deleted.push(record);
  world.away.add(todo.id);
  count(world, 'deleted');
};

// Another instance edited the last one deleted after the delete, so its copy brings it back.
const bringBack = async (world: World) => {
  const record = world.deleted.pop();

  if (!record?.value || typeof record.value !== 'object') return;

  const later = new Date(Date.now() + 60_000).toISOString();

  await world.records.todos.write(
    [{ ...record, at: Date.parse(later), value: { ...record.value, updatedAt: later } }],
    SELF,
  );
  world.away.delete(record.id);
  count(world, 'returned');
};

const touchRun = async (
  world: World,
  step: Extract<Step, { do: 'settle' | 'archive' | 'revive' }>,
) => {
  const run = world.runs.length ? world.runs[step.run % world.runs.length] : undefined;
  const { app } = world.app;

  if (!run) return;

  await settleChat(app, run.key);

  if (step.do === 'archive') await setArchived(app.context, { key: run.key, archived: true });

  // Only a chat is carried on by a message; staged work moves on its own stages.
  if (step.do === 'revive' && run.key.startsWith('chat-')) {
    world.revived++;
    await app.conversations.message(run.key, 'And again.', 'followUp', `again-${world.revived}`);
    await settleChat(app, run.key);
  }
};

const complete = async (world: World, index: number) => {
  const todo = await openCopy(world, index);

  if (!todo) return;

  await call(world, `${todo.id}/complete`, { revision: todo.revision });

  const next = await openCopy(world, index);

  if (next) for (const said of wroteOn(world, todo.id)) wroteOn(world, next.id).add(said);
};

const play = async (world: World, step: Step, at: number) => {
  switch (step.do) {
    case 'press':
    case 'fail': {
      const todo = await openCopy(world, step.todo);

      const failing = step.do === 'fail' ? (step.after ? 'after' : 'before') : undefined;

      return todo ? press(world, todo, failing) : undefined;
    }
    case 'retry':
      return world.last ? press(world, world.last) : undefined;
    case 'delete':
      return remove(world, step.todo);
    case 'return':
      return bringBack(world);
    case 'edit':
      return edit(world, step, at);
    case 'settle':
    case 'archive':
    case 'revive':
      return touchRun(world, step);
    case 'complete':
      return complete(world, step.todo);
  }
};

// (a) and (b): only Start starts anything, never a second run beside one going, also once a deleted
// to-do is back or a start failed after its run existed, and a start that fails before makes none.
// Each run settles before the next step, so none moves on between them.
const checkStarts = async (world: World, pressed: Awaited<ReturnType<typeof play>>) => {
  const made = (await keysOn(world.app.app)).filter((key) => !world.known.has(key));

  for (const key of made) world.known.add(key);

  if (!made.length) return;

  if (!pressed) fail(`(b) ${made.join(', ')} started without a press`);
  else if (pressed.failing === 'before') fail(`(b) a failed start ran ${made.join(', ')}`);
  else if (made.length > 1) fail(`(a) one press started ${made.length} runs`);
  else if (pressed.before.length)
    fail(`(a) a press started ${made[0]} beside ${pressed.before.map(({ key }) => key)}`);

  for (const key of made) {
    count(world, `started ${key.split('-')[0]}`);
    world.runs.push({ key, todo: pressed?.id ?? '' });
    await settleChat(world.app.app, key);
  }
};

// (c) and (d): the owner's marker only on words the owner wrote, and every run going in its
// to-do's progress.
const checkTodos = async (world: World) => {
  for (const todo of await world.app.app.todos.listTodos(world.app.owner))
    if (todo.ownerWrote && !wroteOn(world, todo.id).has(words(todo)))
      fail(`(c) ${todo.id} is marked the owner's, but they didn't write "${words(todo)}"`);

  const live = await goingOn(world.app.app);

  for (const run of world.runs.filter((item) => live.has(item.key) && !world.away.has(item.todo))) {
    const answer = await world.app.request(`/api/todos/${run.todo}/progress`, world.app.cookie);
    const { state } = (await answer.json()) as { state: string };

    if (state !== 'in-progress' && state !== 'needs-you')
      fail(`(d) ${run.key} runs for ${run.todo}, which says ${state}`);
  }
};

const open = async (): Promise<World> => {
  const project = await realpath(await mkdtemp(join(tmpdir(), 'todo-kinds-')));

  cleanups.push(() => rm(project, { recursive: true, force: true }));

  const assigned = [{ key: 'PROJ-7', summary: 'Fix the login', description: 'From Jira.' }];
  const app = await fixture({ assigned, workspace: project });

  app.models.faux.setResponses(
    Array.from({ length: 400 }, () => fauxAssistantMessage('Fixture response. Nothing done.')),
  );

  const world: World = {
    app,
    series: [],
    runs: [],
    known: new Set(await keysOn(app.app)),
    wrote: new Map(),
    revived: 0,
    seen: new Map(),
    records: createLinkedRecords({
      harness: () => app.app.harness,
      root: () => app.app.root,
      context: BACKGROUND_CONTEXT,
      owner: app.owner,
    }),
    deleted: [],
    away: new Set(),
  };

  for (const input of [
    {
      title: 'Water the plants',
      notes: '',
      dueAt: '2026-12-01T09:00:00.000Z',
      timeZone: 'UTC',
      repeat: { kind: 'interval' as const, every: 24, unit: 'hours' as const },
    },
    { title: 'Tidy the site', notes: 'In the project.', project },
    { title: 'Fix the login', notes: '', ticket: 'PROJ-7' },
  ]) {
    const todo = await app.create(input);

    world.series.push(todo.id);
    wroteOn(world, todo.id).add(words(todo));
  }

  return world;
};

const playAll = async (label: string, steps: readonly Step[]) => {
  const world = await open();

  for (const [index, step] of steps.entries()) {
    try {
      await checkStarts(world, await play(world, step, index));
      await checkTodos(world);
    } catch (error) {
      if (!(error instanceof Broken)) throw error;

      throw new Error(
        `${label}, step ${index}: ${error.message}\nsteps: ${JSON.stringify(steps.slice(0, index + 1))}`,
        { cause: error },
      );
    }
  }

  await closeTodos();

  return world.seen;
};

const SEEDS = (Bun.env.TODO_START_SEEDS ?? '20261117').split(',').map(Number);
const RUNS = 4;
const STEPS = 40;

for (const seed of SEEDS)
  test(`every kind of Start holds its invariants through random steps, seed ${seed}`, async () => {
    const seen = new Map<string, number>();

    for (let run = 0; run < RUNS; run++) {
      const outcomes = await playAll(`seed ${seed + run}`, generate(seed + run, STEPS));

      for (const [outcome, times] of outcomes) seen.set(outcome, (seen.get(outcome) ?? 0) + times);
    }

    console.info(`seed ${seed}:`, Object.fromEntries(seen));

    // Every kind ran, a to-do was deleted and came back, and starts failed partway.
    for (const outcome of [
      'started chat',
      'started task',
      'started PROJ',
      'deleted',
      'returned',
      'start failed before',
      'start failed after',
    ])
      expect(seen.get(outcome) ?? 0).toBeGreaterThan(0);
  }, 600_000);
