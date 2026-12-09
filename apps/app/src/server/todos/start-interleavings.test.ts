// Start and sync, interleaved at random on Tower and Mac from a seed, with what must always hold
// checked after every step. A failure names the seed and the steps that led to it.
import { afterEach, expect, test } from 'bun:test';

import { LINK_TODO_PATH } from '@visor/shared/link/link';
import type { Todo } from '@visor/shared/todos/todo-list';
import type { TodoEdit } from '@visor/shared/todos/todo-requests';

import { setArchived } from '~/server/archive/archive';
import type { SyncRecord } from '~/server/link/record-store';
import {
  closePeers,
  context,
  holdCheckouts,
  MAC,
  peers,
  settle,
  TOWER,
} from '~/server/orchestration/peer-runs.fixture';
import type { Application } from '~/server/runtime/application';

import { goingOn, keysOn, random, words } from './start-checks.fixture';
import { copy, pair, recordsOf } from './todo-peers.fixture';
import { OWNER_PRESS } from './todos.fixture';

const checkouts = holdCheckouts();

afterEach(closePeers);

type Side = 'tower' | 'mac';

const SIDES: readonly Side[] = ['tower', 'mac'];
const ADDRESS: Record<Side, string> = { tower: TOWER, mac: MAC };
const across = (side: Side): Side => (side === 'tower' ? 'mac' : 'tower');

type Step =
  | { do: 'press' | 'double'; on: Side; todo: number; there: boolean }
  | { do: 'lost' | 'delete'; on: Side; todo: number }
  | { do: 'unlink' }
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
  wrote: Map<string, Set<string>>;
  revived: number;
  seen: Map<string, number>;
  later: () => void;
  forwarded: Set<string>;
  drop: Set<Side>;
  unlinked: boolean;
  together?: (() => void)[];
};

const count = (world: World, outcome: string) =>
  world.seen.set(outcome, (world.seen.get(outcome) ?? 0) + 1);

// oxlint-disable-next-line visor/comments
// Random steps often name a todo or run that isn't there; a scripted one never should.
const SKIPPED = 'skipped: ';

const skip = (world: World, step: Pick<Step, 'do'>) => {
  count(world, `${SKIPPED}${step.do}`);
};

class Broken extends Error {}

const fail = (message: string): never => {
  throw new Broken(message);
};

const WEIGHTS: [number, (pick: (n: number) => number) => Step][] = [
  [
    24,
    (pick) => ({ do: 'press', on: SIDES[pick(2)] ?? 'tower', todo: pick(3), there: pick(2) === 1 }),
  ],
  [5, (pick) => ({ do: 'retry', on: SIDES[pick(2)] ?? 'tower' })],
  [4, (pick) => ({ do: 'lost', on: SIDES[pick(2)] ?? 'tower', todo: pick(3) })],
  [
    4,
    (pick) => ({ do: 'double', on: SIDES[pick(2)] ?? 'tower', todo: pick(3), there: pick(3) > 0 }),
  ],
  [2, (pick) => ({ do: 'delete', on: SIDES[pick(2)] ?? 'tower', todo: pick(3) })],
  [1, () => ({ do: 'unlink' })],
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

const openCopy = async (world: World, side: Side, index: number) => {
  const series = world.series[index % world.series.length];
  const list = await world.apps[side].todos.listTodos();

  return list.find((todo) => (todo.series ?? todo.id) === series && !todo.completedAt);
};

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

const edit = async (world: World, step: Extract<Step, { do: 'edit' }>, at: number) => {
  const todo = await openCopy(world, step.on, step.todo);

  if (!todo) return skip(world, step);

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

const pressStart = async (
  world: World,
  step: Pick<Step, 'do'> & { on: Side; todo: number; there: boolean },
) => {
  let todo = await openCopy(world, step.on, step.todo);

  if (!todo) {
    skip(world, step);

    return undefined;
  }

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

const involves = async (world: World, from: Side, id: string, side: Side) => {
  const [copy] = (await world.apps[from].todos.findTodos([id])).items;

  return copy?.start?.instance === ADDRESS[side] || Boolean(copy?.asked?.includes(ADDRESS[side]));
};

// Whether a press on `from` must see a run on `side`: its own, or, for a todo that involves that
// linked instance, one it can reach or one it forwarded the todo to, which it can't take as idle.
// A todo that involves no other instance is this one's alone, and its press asks nobody.
const mustSee = (world: World, from: Side, side: Side, id: string, involved: boolean) =>
  side === from ||
  (involved &&
    !world.unlinked &&
    (!world.away.has(side) || world.forwarded.has(`${from} ${id} ${side}`)));

const goingFor = async (world: World, from: Side, id: string) => {
  const going: Run[] = [];
  const involved = await involves(world, from, id, across(from));

  for (const side of SIDES) {
    const live = await goingOn(world.apps[side]);

    going.push(
      ...world.runs.filter(
        (run) =>
          run.todo === id &&
          run.side === side &&
          live.has(run.key) &&
          mustSee(world, from, side, id, involved),
      ),
    );
  }

  return going;
};

const startOn = (world: World, side: Side, todo: Pick<Todo, 'id' | 'revision'>) =>
  world.apps[side].todos
    .startTodo(todo.id, { revision: todo.revision, action: 'run' }, OWNER_PRESS, context)
    .then(
      (answer) => count(world, 'on' in answer ? 'answered there' : 'answered here'),
      () => count(world, 'refused'),
    );

const press = async (world: World, side: Side, todo: Pick<Todo, 'id' | 'revision'>, times = 1) => {
  const before = await goingFor(world, side, todo.id);

  world.last[side] = { id: todo.id, revision: todo.revision };

  if (times > 1) world.together = [];

  await Promise.all(Array.from({ length: times }, () => startOn(world, side, todo)));

  delete world.together;

  return { id: todo.id, before };
};

const observe =
  (world: World, side: Side, serve: World['serve'][Side]) => async (request: Request) => {
    const asked = request.url.endsWith(LINK_TODO_PATH)
      ? ((await request.clone().json()) as { action?: string; todo?: string })
      : undefined;

    if (asked?.action === 'start') await arriveTogether(world);

    const response = await serve(request);

    if (asked?.action !== 'start') return response;

    const reply = (await response.clone().json()) as { key?: string };

    if (reply.key) world.forwarded.add(`${across(side)} ${asked.todo} ${side}`);

    if (world.drop.delete(side)) throw new TypeError('The answer was lost on the way.');

    return response;
  };

const arriveTogether = (world: World) => {
  const waiting = world.together;

  if (!waiting) return undefined;

  return new Promise<void>((resolve) => {
    waiting.push(resolve);

    if (waiting.length === 2) for (const go of waiting.splice(0)) go();
    else setTimeout(resolve, 300);
  });
};

const remove = async (world: World, step: Pick<Step, 'do'> & { on: Side; todo: number }) => {
  const todo = await openCopy(world, step.on, step.todo);

  if (!todo) return skip(world, step);

  await world.apps[step.on].todos.deleteTodo(todo.id, { revision: todo.revision });
};

// Tower takes Mac out of the group while Mac is away, so Mac can't trade its old group back.
const unlink = async (world: World) => {
  if (world.unlinked) return;

  world.unlinked = true;
  peers.delete(MAC);
  await world.apps.tower.link.remove({ url: MAC });

  const view = world.apps.tower.link.view();

  if (view.linked && view.members.some(({ url }) => url === MAC)) {
    fail('Mac is still linked after Tower took it out');
  }

  if (!world.away.has('mac')) peers.set(MAC, world.serve.mac);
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
  if (world.away.size || world.unlinked) return false;

  const to = across(from);

  await copy([world.apps[from], ADDRESS[from]], [world.apps[to], ADDRESS[to]]);

  return true;
};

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

const quiesce = async (world: World) => {
  for (const side of SIDES) setReachable(world, side, true);

  await syncFrom(world, 'tower');
  await syncFrom(world, 'mac');

  if (world.unlinked) return;

  const tower = await readAll(world, 'tower');
  const mac = await readAll(world, 'mac');

  if (JSON.stringify(tower) !== JSON.stringify(mac)) {
    fail(`(e) synced records differ:\nTower ${tower.join('\n')}\nMac ${mac.join('\n')}`);
  }

  await syncFrom(world, 'tower');
  await syncFrom(world, 'mac');

  if (JSON.stringify(await readAll(world, 'tower')) !== JSON.stringify(tower)) {
    fail('(e) syncing again changed the records');
  }
};

const complete = async (world: World, step: Extract<Step, { do: 'complete' }>) => {
  const todo = await openCopy(world, step.on, step.todo);

  if (!todo) return skip(world, step);

  await world.apps[step.on].todos.completeTodo(todo.id, { revision: todo.revision });

  const next = await openCopy(world, step.on, step.todo);

  if (next) {
    for (const said of wroteOn(world, step.on, todo.id)) wroteOn(world, step.on, next.id).add(said);
  }
};

const touchRun = async (
  world: World,
  step: Extract<Step, { do: 'settle' | 'archive' | 'revive' }>,
) => {
  const run = runOf(world, step.run);

  if (!run) return skip(world, step);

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

  if (!batches.length || world.away.size || world.unlinked) return skip(world, step);

  const [batch] = batches.splice(step.batch % batches.length, 1);
  const to = across(step.from);

  if (batch) await (await recordsOf(world.apps[to])).write(batch, ADDRESS[to]);
};

const play = async (world: World, step: Step, at: number) => {
  switch (step.do) {
    case 'press':
    case 'double': {
      const todo = await pressStart(world, step);

      return todo && press(world, step.on, todo, step.do === 'double' ? 2 : 1);
    }
    case 'lost': {
      const todo = await pressStart(world, { ...step, there: true });

      world.drop.add(across(step.on));

      const pressed = todo && (await press(world, step.on, todo));

      world.drop.clear();

      return pressed;
    }
    case 'delete':
      return remove(world, step);
    case 'unlink':
      return unlink(world);
    case 'retry': {
      const last = world.last[step.on];

      if (!last) {
        skip(world, step);

        return undefined;
      }

      return press(world, step.on, last);
    }
    case 'edit':
      return edit(world, step, at);
    case 'sync':
      if (!(await syncFrom(world, step.from))) skip(world, step);

      return undefined;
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

  // Staged work moves on by itself, so only a run still going after the press counts as beside it.
  const still = await stillGoing(world, pressed.before);

  if (made.length && still.length) {
    fail(`(a) a press started ${made[0]?.key} beside ${still.map(({ key }) => key).join(', ')}`);
  }

  for (const run of made) count(world, `started on ${run.side}`);

  world.runs.push(...made);
};

// (c): the owner's marker only where the owner last wrote those words.
const checkOwner = async (world: World) => {
  for (const side of SIDES) {
    for (const todo of await world.apps[side].todos.listTodos()) {
      if (todo.ownerWrote && !wroteOn(world, side, todo.id).has(words(todo))) {
        fail(
          `(c) ${side} marks ${todo.id} as the owner's, but they didn't write "${words(todo)}" there`,
        );
      }
    }
  }
};

const progressOn = (world: World, side: Side, id: string) =>
  world.apps[side].todos
    .todoProgress(id)
    .catch((error: unknown) => ({ state: `refused: ${String(error)}` }));

const stillGoing = async (world: World, runs: readonly Run[]) => {
  const live = { tower: await goingOn(world.apps.tower), mac: await goingOn(world.apps.mac) };

  return runs.filter((run) => live[run.side].has(run.key));
};

const holds = async (world: World, side: Side, id: string) =>
  (await world.apps[side].todos.findTodos([id])).items.length > 0;

// (d): every run going is in the progress answer of the instance that holds it, and one that
// forwarded the todo there, by the test's own record, and still holds its note, says it's going
// there or unknown, never not started, while they're linked.
const checkProgress = async (world: World) => {
  // The screens' brief answers from the others have run out, as they would between looks.
  world.later();

  for (const side of SIDES) {
    const live = await goingOn(world.apps[side]);
    const asker = across(side);

    for (const run of world.runs.filter((item) => item.side === side && live.has(item.key))) {
      const progress =
        (await holds(world, side, run.todo)) && (await progressOn(world, side, run.todo));

      const idle = progress && progress.state !== 'in-progress' && progress.state !== 'needs-you';

      if (idle && (await stillGoing(world, [run])).length) {
        fail(`(d) ${side} runs ${run.key} for ${run.todo} but says ${progress.state}`);
      }

      const [copy] = (await world.apps[asker].todos.findTodos([run.todo])).items;

      // The note is what holds it: one dropped once the run there was seen finished, before the
      // owner revived it, no longer does.
      const told =
        !world.unlinked &&
        world.forwarded.has(`${asker} ${run.todo} ${side}`) &&
        Boolean(copy?.asked?.includes(ADDRESS[side])) &&
        (await holds(world, asker, run.todo)) &&
        (await progressOn(world, asker, run.todo));

      if (told && told.state === 'not-started' && (await stillGoing(world, [run])).length) {
        fail(
          `(d) ${asker} forwarded ${run.todo} to ${side}, which runs ${run.key}, but says not started`,
        );
      }
    }
  }
};

const open = async (): Promise<World> => {
  let clock = 0;
  let ahead = 0;

  // One clock for both, always later, so no two edits are made at the same moment.
  const { tower, mac } = await pair(
    checkouts,
    () => (clock = Math.max(clock + 1, Date.now() + ahead)),
  );

  const towerServe = peers.get(TOWER);
  const macServe = peers.get(MAC);

  if (!towerServe || !macServe) throw new Error('Both instances should be open.');

  const world: World = {
    apps: { tower, mac },
    serve: { tower: towerServe, mac: macServe },
    forwarded: new Set(),
    drop: new Set(),
    unlinked: false,
    series: [],
    runs: [],
    known: { tower: new Set(await keysOn(tower)), mac: new Set(await keysOn(mac)) },
    away: new Set(),
    held: { tower: [], mac: [] },
    last: {},
    wrote: new Map(),
    revived: 0,
    seen: new Map(),
    later: () => {
      ahead += 10_000;
    },
  };

  world.serve = {
    tower: observe(world, 'tower', towerServe),
    mac: observe(world, 'mac', macServe),
  };

  for (const side of SIDES) peers.set(ADDRESS[side], world.serve[side]);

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

const playScripted = async (label: string, steps: readonly Step[]) => {
  const seen = await playAll(label, steps);

  expect([...seen.keys()].filter((outcome) => outcome.startsWith(SKIPPED))).toEqual([]);
};

const SEEDS = (Bun.env.TODO_START_SEEDS ?? '20261117').split(',').map(Number);
const RUNS = 6;
const STEPS = 50;

for (const seed of SEEDS) {
  test(`Start and sync hold their invariants through random interleavings, seed ${seed}`, async () => {
    const seen = new Map<string, number>();

    for (let run = 0; run < RUNS; run++) {
      const outcomes = await playAll(`seed ${seed + run}`, generate(seed + run, STEPS));

      for (const [outcome, times] of outcomes) seen.set(outcome, (seen.get(outcome) ?? 0) + times);

      await closePeers();
    }

    console.info(`seed ${seed}:`, Object.fromEntries(seen));

    for (const outcome of [
      'started on tower',
      'started on mac',
      'answered here',
      'answered there',
      'refused',
    ]) {
      expect(seen.get(outcome) ?? 0).toBeGreaterThan(0);
    }
  }, 600_000);
}

test('a run here still answers once a finished one elsewhere is all the other copy names', async () => {
  await playScripted('reduced: progress', [
    { do: 'press', on: 'tower', todo: 0, there: false },
    { do: 'away', side: 'tower' },
    { do: 'press', on: 'mac', todo: 0, there: false },
    { do: 'back', side: 'tower' },
    { do: 'sync', from: 'mac' },
    { do: 'archive', run: 1 },
  ]);
});

test('a start that lost a merge still stops a second run here after a newer copy arrives', async () => {
  await playScripted('reduced: merge', [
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

test('two forwards of one press at once leave a note that still stops a press while Mac is away', async () => {
  await playScripted('reduced: double', [
    { do: 'press', on: 'tower', todo: 0, there: true },
    { do: 'sync', from: 'tower' },
    { do: 'double', on: 'tower', todo: 0, there: true },
    { do: 'away', side: 'mac' },
    { do: 'press', on: 'tower', todo: 0, there: false },
  ]);
});

test('a todo deleted here and brought back by a newer copy still answers for its run here', async () => {
  await playScripted('reduced: deleted', [
    { do: 'press', on: 'tower', todo: 0, there: false },
    { do: 'delete', on: 'tower', todo: 0 },
    { do: 'edit', on: 'mac', todo: 0, field: 'title' },
    { do: 'sync', from: 'mac' },
    { do: 'press', on: 'mac', todo: 0, there: false },
  ]);
});
