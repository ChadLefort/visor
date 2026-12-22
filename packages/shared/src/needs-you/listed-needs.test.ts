import { expect, it } from 'bun:test';

import type { Ticket } from '../chats/ticket';
import { generalTicket } from '../home/dashboard.fixture';
import type { Todo } from '../todos/todo-list';
import { itemNeed, linkedRowKey, listedNeeds } from './listed-needs';
import type { NeedsYouItem } from './needs-you';
import type { NeedRow } from './needs-you-rows';
import type { RemoteItem } from './priority';
import { remotePlace } from './remote-place';

const NOW = Date.parse('2026-12-22T10:00:00.000Z');

const chat: Ticket = { ...generalTicket, key: 'chat-1', kind: 'chat', question: 'Which one?' };

const linked: RemoteItem = {
  key: 'chat-9',
  kind: 'chat',
  summary: 'Run the audit',
  status: 'waiting',
  updatedAt: '2026-12-22T09:00:00.000Z',
  instance: { url: 'https://tower.example.test', name: 'Tower' },
};

const due: NeedsYouItem = {
  id: 'todo:t1',
  kind: 'todo',
  state: 'due',
  label: 'Todo',
  title: 'Send the invoice',
  action: 'Due today',
  reason: 'Todo',
  target: { kind: 'todo', id: 't1' },
  pulls: [],
};

const row = (id: string, source: NeedRow['source']): NeedRow => ({
  id,
  kind: 'other',
  title: '',
  detail: '',
  actions: [],
  source,
});

const rows = [
  row(linkedRowKey(linked), { kind: 'linked', item: linked }),
  row('chat-1', { kind: 'item', item: { ...chat, summary: 'Older words' } }),
  row('todo:t1', { kind: 'need', need: due }),
];

const todo: Todo = {
  id: 't1',
  title: 'Send the invoice',
  notes: '',
  revision: 1,
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-01T10:00:00.000Z',
};

it("keeps the server's order, with each chat as the dashboard has it now", () => {
  const needs = listedNeeds(rows, {
    here: { waiting: [chat], todos: [todo] },
    linked: [linked],
    now: NOW,
  });

  expect(needs).toEqual([
    itemNeed(linked),
    itemNeed(chat),
    { kind: 'need', id: due.id, need: due },
  ]);
});

it('drops a chat that no longer waits, a todo that is done and a linked chat that is gone', () => {
  const done = { ...todo, completedAt: '2026-12-22T09:59:00.000Z' };

  expect(listedNeeds(rows, { here: { waiting: [], todos: [done] }, linked: [], now: NOW })).toEqual(
    [],
  );
});

it('opens a linked chat where it waits only when that instance is linked here too', () => {
  const asking: RemoteItem = {
    ...linked,
    remoteWaiting: {
      instance: { url: 'https://mac.example.test', name: 'Mac' },
      chat: { key: 'chat-3', summary: 'Ask' },
      kind: 'question',
    },
  };

  expect(remotePlace(asking, () => true)).toEqual({
    instance: { url: 'https://mac.example.test', name: 'Mac' },
    page: '/chat/chat-3',
  });
  expect(remotePlace(asking, () => false).page).toBe('/chat/chat-9');
});
