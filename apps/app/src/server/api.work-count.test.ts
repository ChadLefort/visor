import { afterEach, expect, it } from 'bun:test';

import { loadConfig } from '@/server/runtime/config.fixture';
import { TRANSCRIPT_PAGE } from '@/server/runtime/snapshot/snapshot-messages';
import { openCountedApplication, seedChats, seedTurns } from '@/server/work-count.fixture';

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanups.splice(0).reverse()) await close();
});

// What each control the owner clicks sends, for a chat with a long transcript on a board of several.
const controls = (key: string, todo: { id: string; revision: number }) => [
  { path: '/api/pins', body: { pin: { kind: 'item', key }, pinned: true } },
  { path: '/api/conversations/archive', body: { key, archived: true } },
  { path: '/api/conversations/archive', body: { key, archived: false } },
  { path: '/api/vim', body: { enabled: true } },
  { path: `/api/tickets/${key}/title`, body: { title: 'Renamed' } },
  { path: `/api/tickets/${key}/mode`, body: { mode: 'auto' } },
  { path: `/api/tickets/${key}/todos`, body: { subject: 'Check the board' } },
  { path: '/api/todos', body: { title: 'Order the cake', notes: '' } },
  { path: `/api/todos/${todo.id}/complete`, body: { revision: todo.revision } },
];

it('answers a click without starting a program or reading a whole transcript', async () => {
  const counted = await openCountedApplication({ config: loadConfig() });

  cleanups.push(counted.close);

  const [key] = await seedChats(counted, 4);

  await seedTurns(counted, key, TRANSCRIPT_PAGE * 4);

  const created = await counted.request('POST', '/api/todos', { title: 'Buy candles', notes: '' });
  const todo: { id: string; revision: number } = JSON.parse(created.text);

  for (const { path, body } of controls(key, todo)) {
    const { result, work } = await counted.work(() => counted.request('POST', path, body));

    expect({ path, ok: result.status < 300 }).toEqual({ path, ok: true });
    expect({ path, spawned: work.spawned }).toEqual({ path, spawned: [] });
    // Archiving reads the latest page twice, for the ticket and for a question left open.
    expect({ path, bounded: work.rows <= TRANSCRIPT_PAGE * 2 }).toEqual({ path, bounded: true });
  }
});
