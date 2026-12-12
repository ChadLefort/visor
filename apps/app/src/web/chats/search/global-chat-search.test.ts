import { expect, it } from 'bun:test';

import { filterOptions } from '@visor/shared/chats/chat-filters';
import type { Ticket } from '@visor/shared/chats/ticket';
import { generalTicket } from '@visor/shared/home/dashboard.fixture';
import type { ViewId } from '@visor/shared/navigation/views';

import {
  conversationScope,
  inView,
  searchConversations,
  visibleConversations,
} from './global-chat-search';

const items: Ticket[] = [
  { ...generalTicket, kind: 'chat', key: 'chat-home', summary: 'A personal conversation' },
  {
    ...generalTicket,
    kind: 'chat',
    key: 'chat-a',
    summary: 'Repair login',
    repository: '/work/alpha',
    status: 'running',
    linkedTicket: { key: 'PROJ-42', summary: 'Session handling' },
  },
  {
    ...generalTicket,
    kind: 'chat',
    key: 'chat-b',
    summary: 'Nightly report',
    repository: '/work/beta',
    origin: 'cron',
    branch: 'report-refresh',
  },
  { ...generalTicket, kind: 'chat', key: 'chat-voice', summary: 'Voice note', origin: 'voice' },
  {
    ...generalTicket,
    source: 'jira',
    key: 'PROJ-99',
    summary: 'Ticket login failure',
    status: 'waiting',
  },
  { ...generalTicket, key: 'task-done', summary: 'Completed local task', status: 'completed' },
];

const projects = [
  { path: '/work/alpha', name: 'Accounts' },
  { path: '/work/beta', name: 'Reports' },
];

it('searches primary conversations across projects and general/ticket scopes by current-instance metadata', () => {
  expect(searchConversations(items, projects, '')).toEqual(items);
  expect(searchConversations(items, projects, '  LOGIN  ').map((item) => item.key)).toEqual([
    'chat-a',
    'PROJ-99',
  ]);
  expect(searchConversations(items, projects, 'accounts').map((item) => item.key)).toEqual([
    'chat-a',
  ]);
  expect(searchConversations(items, projects, 'PROJ-42').map((item) => item.key)).toEqual([
    'chat-a',
  ]);
  expect(searchConversations(items, projects, '/work/beta').map((item) => item.key)).toEqual([
    'chat-b',
  ]);
  expect(searchConversations(items, projects, 'report-refresh').map((item) => item.key)).toEqual([
    'chat-b',
  ]);
  expect(searchConversations(items, projects, 'not on this instance')).toEqual([]);
});

const options = (view: ViewId, rows: readonly Ticket[], chosen: string[]) =>
  filterOptions(
    conversationScope(view).groups,
    rows,
    chosen,
    (path) => projects.find((project) => project.path === path)?.name,
  );

const keys = (view: ViewId, chosen: string[], rows = items.filter((item) => inView(view, item))) =>
  visibleConversations(options(view, rows, chosen), rows, chosen, items).map(({ key }) => key);

it('keeps snoozed chats and tickets searchable, including their normal status filters', () => {
  const snoozed = items.map((item) => ({
    ...item,
    snoozedUntil: new Date(Date.now() + 3_600_000).toISOString(),
  }));

  const matches = searchConversations(snoozed, projects, 'login');

  expect(matches.map((item) => item.key)).toEqual(['chat-a', 'PROJ-99']);
  expect(keys('work', ['working'], matches)).toEqual(['chat-a']);
  expect(keys('work', ['attention'], matches)).toEqual(['PROJ-99']);
});

it("gives Chats its own rows and filters, and Work and every other view Work's", () => {
  expect(items.filter((item) => inView('chat', item)).map(({ key }) => key)).toEqual([
    'chat-home',
    'chat-voice',
  ]);
  expect(items.filter((item) => inView('work', item)).map(({ key }) => key)).toEqual([
    'chat-a',
    'chat-b',
    'PROJ-99',
    'task-done',
  ]);
  expect(items.filter((item) => inView('usage', item))).toEqual(items);

  expect(keys('chat', ['voice'])).toEqual(['chat-voice']);
  expect(keys('chat', ['cron'])).toEqual([]);
  expect(keys('work', ['project:/work/beta'])).toEqual(['chat-b']);
  expect(keys('work', ['unsorted', 'project:/work/alpha'])).toEqual([
    'chat-a',
    'PROJ-99',
    'task-done',
  ]);
  expect(keys('usage', ['chats', 'working'])).toEqual(['chat-a']);
});
