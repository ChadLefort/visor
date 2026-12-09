// Tower and Mac holding the same todos, as the peer tests see them: each instance's records, and
// a sync round copying one's to the other.
import type { Todo } from '@visor/shared/todos/todo-list';

import { context, MAC, openMac, openTower, TOWER } from '~/server/orchestration/peer-runs.fixture';
import type { Checkouts } from '~/server/orchestration/peer-runs.fixture';
import { createLinkedRecords } from '~/server/planning/linked-records';
import type { Application } from '~/server/runtime/application';

import { TodoListDoc } from './documents';
import { OWNER_PRESS } from './todos.fixture';

// The owner an instance makes synced todos theirs, as its sync does.
const ownerOf = async (app: Application) => {
  const made = await app.todos.createTodo({ title: 'Owner', notes: '' });
  const stored = (await app.harness.snapshot(TodoListDoc, app.root.id, context))?.todos[made.id];

  await app.todos.deleteTodo(made.id, { revision: 0 });

  if (!stored) throw new Error('No owner.');

  return stored.owner;
};

const owners = new Map<Application, Awaited<ReturnType<typeof ownerOf>>>();

export const recordsOf = async (app: Application) => {
  const owner = owners.get(app) ?? (await ownerOf(app));

  owners.set(app, owner);

  return createLinkedRecords({ harness: () => app.harness, root: () => app.root, context, owner })
    .todos;
};

export const copy = async (
  from: [Application, string],
  to: [Application, string],
  change = (todo: object) => todo,
) => {
  const records = await (await recordsOf(from[0])).read(from[1]);

  await (
    await recordsOf(to[0])
  ).write(
    records.map((record) =>
      record.value && typeof record.value === 'object'
        ? { ...record, value: change(record.value) }
        : record,
    ),
    to[1],
  );
};

export const sync = (tower: Application, mac: Application, change?: (todo: object) => object) =>
  copy([tower, TOWER], [mac, MAC], change);

export const syncBack = (mac: Application, tower: Application) => copy([mac, MAC], [tower, TOWER]);

const alwaysLater = () => {
  let clock = 0;

  return () => (clock = Math.max(clock + 1, Date.now()));
};

// oxlint-disable-next-line visor/comments
// Both instances share one clock that is always later, so no two edits share a moment.
export const pair = async (checkouts: Checkouts, now = alwaysLater()) => {
  const { tower: home, mac: there } = await checkouts();
  const mac = await openMac(there, {}, { now });
  const tower = await openTower(home, undefined, { now });

  return { tower, mac };
};

export const pressIn = (app: Application, todo: Pick<Todo, 'id' | 'revision'>) =>
  app.todos.startTodo(todo.id, { revision: todo.revision, action: 'run' }, OWNER_PRESS, context);

export const chatsOf = async (app: Application) => (await app.dashboard()).chats ?? [];

export const todoSyncOn = async (tower: Application, mac: Application) => {
  await tower.link.setSync({ todos: true });
  await mac.link.setSync({ todos: true });
};
