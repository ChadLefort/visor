import { afterEach, expect, it, setSystemTime } from 'bun:test';

import { loadConfig } from '@/server/runtime/config.fixture';
import { type CountedApplication, openCountedApplication } from '@/server/work-count.fixture';

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  setSystemTime();

  for (const close of cleanups.splice(0).reverse()) await close();
});

const open = async () => {
  const counted = await openCountedApplication({ config: loadConfig() });

  cleanups.push(counted.close);

  return counted;
};

type Todo = { id: string; revision: number };

const addTodos = async ({ request }: CountedApplication, count: number, done: boolean) => {
  for (let index = 0; index < count; index += 1) {
    const created = await request('POST', '/api/todos', {
      title: `Order cake ${index}`,
      notes: '',
    });

    const todo: Todo = JSON.parse(created.text);

    if (done)
      expect(
        (await request('POST', `/api/todos/${todo.id}/complete`, { revision: todo.revision }))
          .status,
      ).toBe(200);
  }
};

it('checks a to-do off without reading a conversation or starting a program', async () => {
  const counted = await open();
  const created = await counted.request('POST', '/api/todos', { title: 'Buy candles', notes: '' });
  const todo: Todo = JSON.parse(created.text);

  const { result, work } = await counted.work(() =>
    counted.request('POST', `/api/todos/${todo.id}/complete`, { revision: todo.revision }),
  );

  expect(result.status).toBe(200);
  expect(work.scans).toBe(0);
  expect(work.spawned).toEqual([]);
});

// The dashboard carries open to-dos and ones completed in the last week; older ones are counted.
it('carries no more in the dashboard for more done to-dos than their count', async () => {
  const counted = await open();

  await addTodos(counted, 2, false);
  await addTodos(counted, 2, true);

  const few = await counted.request('GET', '/api/dashboard');

  // Completed more than a week ago, as a year of use leaves most of them.
  setSystemTime(new Date(Date.now() - 8 * 24 * 60 * 60_000));
  await addTodos(counted, 10, true);
  setSystemTime();

  const many = await counted.request('GET', '/api/dashboard');

  // A count of done to-dos may grow by a digit; a to-do is a few hundred bytes.
  expect(many.bytes - few.bytes).toBeLessThan(100);
});

// Only Start starts work: the rest reads no conversation and spawns nothing, links and all.
it('edits, links, moves and dates a to-do with a ticket and project without any work', async () => {
  const counted = await open();
  const fields = { title: 'Fix the login', notes: '', ticket: 'PROJ-7', project: '/work/app' };
  const created = await counted.request('POST', '/api/todos', fields);
  const todo: Todo = JSON.parse(created.text);

  const { result, work } = await counted.work(async () => {
    const edited = await counted.request('POST', `/api/todos/${todo.id}/edit`, {
      ...fields,
      dueAt: '2099-01-05T09:00:00.000Z',
      timeZone: 'UTC',
      conversationKeys: ['PROJ-9'],
      start: { workflow: 'build' },
      revision: todo.revision,
    });

    await counted.request('POST', `/api/todos/${todo.id}/move`, { beforeId: null });

    return edited;
  });

  expect(result.status).toBe(200);
  expect(work.scans).toBe(0);
  expect(work.spawned).toEqual([]);
});
