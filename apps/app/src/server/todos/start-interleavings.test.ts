// Start and sync, interleaved at random on Tower and Mac from a seed, with what must always hold
// checked after every step. A failure names the seed and the steps that led to it.
import { afterEach, expect, test } from 'bun:test';

import type { Todo } from '@visor/shared/todo-list';
import type { TodoEdit } from '@visor/shared/todo-requests';
import { isActiveTicket, needsOwner } from '@visor/shared/types';

import { setArchived } from '@/server/archive/archive';
import type { SyncRecord } from '@/server/link/record-store';
import {
  closePeers,
  context,
  MAC,
  peers,
  settle,
  TOWER,
} from '@/server/orchestration/peer-runs.fixture';
import type { Application } from '@/server/runtime/application';
import { BoardDoc } from '@/server/workflow/documents';

import { copy, pair, recordsOf } from './todo-peers.fixture';

afterEach(closePeers);

type Side = 'tower' | 'mac';

const SIDES: readonly Side[] = ['tower', 'mac'];
const ADDRESS: Record<Side, string> = { tower: TOWER, mac: MAC };
const across = (side: Side): Side => (side === 'tower' ? 'mac' : 'tower');

/** One step of an interleaving; `todo`, `run` and `batch` pick among what exists then. */
type Step =
  | { do: 'press'; on: Side; todo: number; there: boolean }
  | { do: 'retry'; on: Side }
  | { do: 'edit'; on: Side; todo: number; field: 'title' | 'notes' | 'date' | 'links' }
  | { do: 'sync' | 'hold'; from: Side }
  | { do: 'deliver'; from: Side; batch: number }
  | { do: 'settle' | 'archive' | 'revive'; run: number }
  | { do: 'away' | 'back'; side: Side }
  | { do: 'complete'; on: Side; todo: number }
  | { do: 'quiesce' };

type Run = { side: Side; key: string; todo: string };

type World = {
  apps: Record<Side, Application>;
  serve: Record<Side, (request: Request) => Promise<Response> | Response>;
  series: string[];
  runs: Run[];
  known: Record<Side, Set<string>>;
  away: Set<Side>;
  held: Record<Side, SyncRecord[][]>;
  last: Partial<Record<Side, Pick<Todo, 'id' | 'revision'>>>;
  /** The words the owner wrote on each instance, by `side id`. */
  wrote: Map<string, Set<string>>;
  revived: number;
  /** How often each outcome came up, so a seed that exercises nothing shows. */
  seen: Map<string, number>;
};

const count = (world: World, outcome: string) =>
  world.seen.set(outcome, (world.seen.get(outcome) ?? 0) + 1);

class Broken extends Error {}

const fail = (message: string): never => {
  throw new Broken(message);
};

// Mulberry32: the same steps from the same seed on every machine.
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

const WEIGHTS: [number, (pick: (n: number) => number) => Step][] = [
  [
    24,
    (pick) => ({ do: 'press', on: SIDES[pick(2)] ?? 'tower', todo: pick(3), there: pick(2) === 1 }),
  ],
  [5, (pick) => ({ do: 'retry', on: SIDES[pick(2)] ?? 'tower' })],
  [
    18,
    (pick) => ({
      do: 'edit',
      on: SIDES[pick(2)] ?? 'tower',
      todo: pick(3),
      field: (['title', 'notes', 'date', 'links'] as const)[pick(4)] ?? 'title',
    }),
  ],
  [14, (pick) => ({ do: 'sync', from: SIDES[pick(2)] ?? 'tower' })],
  [5, (pick) => ({ do: 'hold', from: SIDES[pick(2)] ?? 'tower' })],
  [5, (pick) => ({ do: 'deliver', from: SIDES[pick(2)] ?? 'tower', batch: pick(8) })],
  [4, (pick) => ({ do: 'settle', run: pick(64) })],
  [6, (pick) => ({ do: 'archive', run: pick(64) })],
  [3, (pick) => ({ do: 'revive', run: pick(64) })],
  [4, (pick) => ({ do: 'away', side: SIDES[pick(2)] ?? 'tower' })],
  [5, (pick) => ({ do: 'back', side: SIDES[pick(2)] ?? 'tower' })],
  [4, (pick) => ({ do: 'complete', on: SIDES[pick(2)] ?? 'tower', todo: pick(3) })],
  [3, () => ({ do: 'quiesce' })],
];

/** `count` steps from `seed`. */
const generate = (seed: number, count: number): Step[] => {
  const next = random(seed);
  const pick = (n: number) => Math.floor(next() * n);
  const total = WEIGHTS.reduce((sum, [weight]) => sum + weight, 0);

  return Array.from({ length: count }, () => {
    let roll = pick(total);

    for (const [weight, make] of WEIGHTS) {
      if (roll < weight) return make(pick);

      roll -= weight;
    }

    return { do: 'quiesce' };
  });
};

const words = (todo: Pick<Todo, 'title' | 'notes'>) =>
  `${todo.title.replace(/\s+/g, ' ').trim()}\n${todo.notes.replace(/\s+/g, ' ').trim()}`;

// The open occurrence of the `index`th to-do on one instance, if it has one.
const openCopy = async (world: World, side: Side, index: number) => {
  const series = world.series[index % world.series.length];
  const list = await world.apps[side].todos.listTodos();

  return list.find((todo) => (todo.series ?? todo.id) === series && !todo.completedAt);
};

// What an edit sends back: the owner's fields as they are, from the revision shown.
const editOf = (todo: Todo): TodoEdit => ({
  title: todo.title,
  notes: todo.notes,
  revision: todo.revision,
  ...(todo.dueAt ? { dueAt: todo.dueAt } : {}),
  ...(todo.timeZone ? { timeZone: todo.timeZone } : {}),
  ...(todo.repeat ? { repeat: todo.repeat } : {}),
  ...(todo.conversationKeys?.length ? { conversationKeys: todo.conversationKeys } : {}),
  ...(todo.urls?.length ? { urls: todo.urls } : {}),
  ...(todo.start ? { start: todo.start } : {}),
});

const wroteOn = (world: World, side: Side, id: string) => {
  const key = `${side} ${id}`;
  const set = world.wrote.get(key) ?? new Set<string>();

  world.wrote.set(key, set);

  return set;
};

// Whether a conversation still goes on its instance, as the dashboard shows it.
const goingOn = async (app: Application) => {
  const dashboard = await app.dashboard();

  return new Set(
    [...(dashboard.chats ?? []), ...dashboard.tickets].flatMap((row) =>
      !row.archivedAt && (needsOwner(row) || isActiveTicket(row)) ? [row.key] : [],
    ),
  );
};

const keysOn = async (app: Application) =>
  Object.keys((await app.harness.snapshot(BoardDoc, app.root.id, context))?.tickets ?? {});

const edit = async (world: World, step: Extract<Step, { do: 'edit' }>, at: number) => {
  const todo = await openCopy(world, step.on, step.todo);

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

  const after = await world.apps[step.on].todos.editTodo(todo.id, changed);

  if (words(after) !== words(todo)) wroteOn(world, step.on, todo.id).add(words(after));
};

// The owner chooses where it runs, as an edit, then presses Start.
const pressStart = async (world: World, step: Extract<Step, { do: 'press' }>) => {
  let todo = await openCopy(world, step.on, step.todo);

  if (!todo) return undefined;

  const instance = step.there ? ADDRESS[across(step.on)] : undefined;

  if (todo.start?.instance !== instance) {
    const { start: _start, ...base } = editOf(todo);

    todo = await world.apps[step.on].todos.editTodo(todo.id, {
      ...base,
      ...(instance ? { start: { instance } } : {}),
    });
  }

  return todo;
};

// The runs of a to-do going on instances that answer, before a press.
const goingFor = async (world: World, id: string) => {
  const going: Run[] = [];

  for (const side of SIDES) {
    if (world.away.has(side)) continue;

    const live = await goingOn(world.apps[side]);

    going.push(
      ...world.runs.filter((run) => run.todo === id && run.side === side && live.has(run.key)),
    );
  }

  return going;
};

const press = async (world: World, side: Side, todo: Pick<Todo, 'id' | 'revision'>) => {
  const before = await goingFor(world, todo.id);

  world.last[side] = { id: todo.id, revision: todo.revision };

  await world.apps[side].todos.startTodo(todo.id, { revision: todo.revision, action: 'run' }).then(
    (answer) => count(world, 'on' in answer ? 'answered there' : 'answered here'),
    () => count(world, 'refused'),
  );

  return { id: todo.id, before };
};

const runOf = (world: World, index: number) =>
  world.runs.length ? world.runs[index % world.runs.length] : undefined;

const setReachable = (world: World, side: Side, reachable: boolean) => {
  if (reachable) {
    world.away.delete(side);
    peers.set(ADDRESS[side], world.serve[side]);
  } else {
    world.away.add(side);
    peers.delete(ADDRESS[side]);
  }
};

const syncFrom = async (world: World, from: Side) => {
  if (world.away.size) return;

  const to = across(from);

  await copy([world.apps[from], ADDRESS[from]], [world.apps[to], ADDRESS[to]]);
};

// Every record an instance offers, each with its fields in one order, so two copies compare.
const readAll = async (world: World, side: Side) =>
  (await (await recordsOf(world.apps[side])).read(ADDRESS[side]))
    .map((record) => JSON.stringify(sorted(record)))
    .toSorted();

const sorted = (value: unknown): unknown =>
  Array.isArray(value)
    ? value.map(sorted)
    : value && typeof value === 'object'
      ? Object.fromEntries(
          Object.entries(value)
            .toSorted(([a], [b]) => a.localeCompare(b))
            .map(([key, item]) => [key, sorted(item)]),
        )
      : value;

// With both back and no new edits, a sync each way leaves both holding the same records, and
// syncing again changes nothing.
const quiesce = async (world: World) => {
  for (const side of SIDES) setReachable(world, side, true);

  await syncFrom(world, 'tower');
  await syncFrom(world, 'mac');

  const tower = await readAll(world, 'tower');
  const mac = await readAll(world, 'mac');

  if (JSON.stringify(tower) !== JSON.stringify(mac))
    fail(`(e) synced records differ:\nTower ${tower.join('\n')}\nMac ${mac.join('\n')}`);

  await syncFrom(world, 'tower');
  await syncFrom(world, 'mac');

  if (JSON.stringify(await readAll(world, 'tower')) !== JSON.stringify(tower))
    fail('(e) syncing again changed the records');
};

const complete = async (world: World, step: Extract<Step, { do: 'complete' }>) => {
  const todo = await openCopy(world, step.on, step.todo);

  if (!todo) return;

  await world.apps[step.on].todos.completeTodo(todo.id, { revision: todo.revision });

  const next = await openCopy(world, step.on, step.todo);

  if (next)
    for (const said of wroteOn(world, step.on, todo.id)) wroteOn(world, step.on, next.id).add(said);
};

const touchRun = async (
  world: World,
  step: Extract<Step, { do: 'settle' | 'archive' | 'revive' }>,
) => {
  const run = runOf(world, step.run);

  if (!run) return;

  const app = world.apps[run.side];

  await settle(app, run.key);

  if (step.do === 'archive') await setArchived(app.context, { key: run.key, archived: true });

  if (step.do === 'revive') {
    world.revived++;
    await app.conversations.message(run.key, 'And again.', 'followUp', `again-${world.revived}`);
    await settle(app, run.key);
  }
};

const hold = async (world: World, from: Side) => {
  world.held[from].push(await (await recordsOf(world.apps[from])).read(ADDRESS[from]));
};

const deliver = async (world: World, step: Extract<Step, { do: 'deliver' }>) => {
  const batches = world.held[step.from];

  if (!batches.length || world.away.size) return;

  const [batch] = batches.splice(step.batch % batches.length, 1);
  const to = across(step.from);

  if (batch) await (await recordsOf(world.apps[to])).write(batch, ADDRESS[to]);
};

/** Plays one step; a press answers its to-do and the runs going for it before. */
const play = async (world: World, step: Step, at: number) => {
  switch (step.do) {
    case 'press': {
      const todo = await pressStart(world, step);

      return todo ? press(world, step.on, todo) : undefined;
    }
    case 'retry': {
      const last = world.last[step.on];

      return last ? press(world, step.on, last) : undefined;
    }
    case 'edit':
      return edit(world, step, at);
    case 'sync':
      return syncFrom(world, step.from);
    case 'hold':
      return hold(world, step.from);
    case 'deliver':
      return deliver(world, step);
    case 'settle':
    case 'archive':
    case 'revive':
      return touchRun(world, step);
    case 'away':
    case 'back':
      return setReachable(world, step.side, step.do === 'back');
    case 'complete':
      return complete(world, step);
    case 'quiesce':
      return quiesce(world);
  }
};

// (a) and (b): only a press starts anything, and never a second run beside one going.
const checkStarts = async (world: World, pressed: Awaited<ReturnType<typeof play>>) => {
  const made: Run[] = [];

  for (const side of SIDES) {
    for (const key of await keysOn(world.apps[side])) {
      if (world.known[side].has(key)) continue;

      world.known[side].add(key);

      if (!pressed) fail(`(b) ${key} started on ${side} without a press`);
      else made.push({ side, key, todo: pressed.id });
    }
  }

  if (!pressed) return;

  if (made.length > 1) fail(`(a) one press started ${made.length} runs`);

  if (made.length && pressed.before.length)
    fail(`(a) a press started ${made[0]?.key} beside ${pressed.before.map(({ key }) => key)}`);

  for (const run of made) count(world, `started on ${run.side}`);

  world.runs.push(...made);
};

// (c): the owner's marker only where the owner last wrote those words.
const checkOwner = async (world: World) => {
  for (const side of SIDES)
    for (const todo of await world.apps[side].todos.listTodos())
      if (todo.ownerWrote && !wroteOn(world, side, todo.id).has(words(todo)))
        fail(
          `(c) ${side} marks ${todo.id} as the owner's, but they didn't write "${words(todo)}" there`,
        );
};

// (d): every run going is in its own instance's progress answer.
const checkProgress = async (world: World) => {
  for (const side of SIDES) {
    const live = await goingOn(world.apps[side]);

    for (const run of world.runs.filter((item) => item.side === side && live.has(item.key))) {
      const progress = await world.apps[side].todos
        .todoProgress(run.todo)
        .catch((error: unknown) => ({ state: `refused: ${String(error)}` }));

      if (progress.state !== 'in-progress' && progress.state !== 'needs-you')
        fail(`(d) ${side} runs ${run.key} for ${run.todo} but says ${progress.state}`);
    }
  }
};

const open = async (): Promise<World> => {
  let clock = 0;
  // One clock for both, always later, so no two edits are made at the same moment.
  const { tower, mac } = await pair(() => (clock = Math.max(clock + 1, Date.now())));
  const towerServe = peers.get(TOWER);
  const macServe = peers.get(MAC);

  if (!towerServe || !macServe) throw new Error('Both instances should be open.');

  const world: World = {
    apps: { tower, mac },
    serve: { tower: towerServe, mac: macServe },
    series: [],
    runs: [],
    known: { tower: new Set(await keysOn(tower)), mac: new Set(await keysOn(mac)) },
    away: new Set(),
    held: { tower: [], mac: [] },
    last: {},
    wrote: new Map(),
    revived: 0,
    seen: new Map(),
  };

  for (const input of [
    { title: 'Tidy the site', notes: '' },
    { title: 'Write the notes', notes: 'Short ones.' },
    {
      title: 'Water the plants',
      notes: '',
      dueAt: '2026-12-01T09:00:00.000Z',
      timeZone: 'UTC',
      repeat: { kind: 'interval' as const, every: 24, unit: 'hours' as const },
    },
  ]) {
    const todo = await tower.todos.createTodo(input, undefined, context, true);

    world.series.push(todo.id);
    wroteOn(world, 'tower', todo.id).add(words(todo));
  }

  await syncFrom(world, 'tower');

  return world;
};

/** Plays `steps` on a fresh Tower and Mac, checking every invariant after each one. */
const playAll = async (label: string, steps: readonly Step[]) => {
  const world = await open();

  for (const [index, step] of steps.entries()) {
    try {
      const pressed = await play(world, step, index);

      await checkStarts(world, pressed);
      await checkOwner(world);
      await checkProgress(world);
    } catch (error) {
      if (!(error instanceof Broken)) throw error;

      throw new Error(
        `${label}, step ${index}: ${error.message}\nsteps: ${JSON.stringify(steps.slice(0, index + 1))}`,
        { cause: error },
      );
    }
  }

  await quiesce(world);

  for (const run of world.runs) await settle(world.apps[run.side], run.key);

  return world.seen;
};

const SEEDS = (Bun.env.TODO_START_SEEDS ?? '20261117').split(',').map(Number);
const RUNS = 6;
const STEPS = 50;

for (const seed of SEEDS)
  test(`Start and sync hold their invariants through random interleavings, seed ${seed}`, async () => {
    const seen = new Map<string, number>();

    for (let run = 0; run < RUNS; run++) {
      const outcomes = await playAll(`seed ${seed + run}`, generate(seed + run, STEPS));

      for (const [outcome, times] of outcomes) seen.set(outcome, (seen.get(outcome) ?? 0) + times);

      await closePeers();
    }

    console.info(`seed ${seed}:`, Object.fromEntries(seen));

    // The steps reached every outcome: runs on both, answers from both and refusals.
    for (const outcome of [
      'started on tower',
      'started on mac',
      'answered here',
      'answered there',
      'refused',
    ])
      expect(seen.get(outcome) ?? 0).toBeGreaterThan(0);
  }, 600_000);

test('a run here still answers once a finished one elsewhere is all the other copy names', async () => {
  await playAll('reduced: progress', [
    { do: 'press', on: 'tower', todo: 0, there: false },
    // Mac can't ask Tower, so its press starts a run of its own.
    { do: 'away', side: 'tower' },
    { do: 'press', on: 'mac', todo: 0, there: false },
    { do: 'back', side: 'tower' },
    { do: 'sync', from: 'mac' },
    { do: 'archive', run: 1 },
  ]);
});

test('a start that lost a merge still stops a second run here after a newer copy arrives', async () => {
  await playAll('reduced: merge', [
    { do: 'press', on: 'tower', todo: 0, there: false },
    { do: 'away', side: 'tower' },
    { do: 'press', on: 'mac', todo: 0, there: false },
    { do: 'back', side: 'tower' },
    { do: 'sync', from: 'mac' },
    { do: 'edit', on: 'mac', todo: 0, field: 'notes' },
    { do: 'sync', from: 'mac' },
    { do: 'archive', run: 1 },
    { do: 'press', on: 'tower', todo: 0, there: false },
  ]);
});
