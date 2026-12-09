import { expect, it } from 'bun:test';

import type { Ticket } from '@visor/shared/chats/ticket';
import { generalTicket } from '@visor/shared/home/dashboard.fixture';

import { applyFilter, countFilters } from '~/web/shared/filters/filters';

import fixtures from './chat-filters.fixtures.json';
import { GLOBAL_CONVERSATION_FILTERS, searchConversations } from './global-chat-search';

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

it('keeps snoozed chats and tickets searchable, including their normal status filters', () => {
  const snoozed = items.map((item) => ({
    ...item,
    snoozedUntil: new Date(Date.now() + 3_600_000).toISOString(),
  }));

  const matches = searchConversations(snoozed, projects, 'login');

  expect(matches.map((item) => item.key)).toEqual(['chat-a', 'PROJ-99']);
  expect(
    applyFilter(GLOBAL_CONVERSATION_FILTERS, matches, ['working']).map((item) => item.key),
  ).toEqual(['chat-a']);
  expect(
    applyFilter(GLOBAL_CONVERSATION_FILTERS, matches, ['attention']).map((item) => item.key),
  ).toEqual(['PROJ-99']);
});

it('preserves type, source, status and origin filters once, with counts from all query matches', () => {
  const ids = GLOBAL_CONVERSATION_FILTERS.map((filter) => filter.id);

  const keys = (...chosen: string[]) =>
    applyFilter(GLOBAL_CONVERSATION_FILTERS, items, chosen).map((item) => item.key);

  expect(new Set(ids).size).toBe(ids.length);
  expect(ids).toEqual(
    expect.arrayContaining([
      'chats',
      'tickets',
      'attention',
      'working',
      'done',
      'jira',
      'local',
      'linked',
      'cron',
      'voice',
      'discord',
    ]),
  );
  expect(keys('working')).toEqual(['chat-a']);
  expect(keys('cron')).toEqual(['chat-b']);
  expect(keys('linked')).toEqual(['chat-a']);
  expect(keys('jira')).toEqual(['PROJ-99']);
  expect(keys('done')).toEqual(['task-done']);
  expect(keys('attention')).toEqual(['PROJ-99']);
  expect(keys('tickets')).toEqual(['PROJ-99', 'task-done']);
  expect(keys('yours')).toEqual(['chat-home', 'chat-a']);
  expect(keys('cron', 'jira')).toEqual(['chat-b', 'PROJ-99']);
  expect(keys('chats', 'tickets')).toEqual(items.map((item) => item.key));
  expect(keys('tickets', 'working')).toEqual([]);
  expect(keys('chats', 'working')).toEqual(['chat-a']);
  expect(keys('attention', 'done')).toEqual(['PROJ-99', 'task-done']);
  expect(keys('linked', 'yours', 'working')).toEqual(['chat-a']);
  expect(
    countFilters(GLOBAL_CONVERSATION_FILTERS, searchConversations(items, projects, 'report')),
  ).toContainEqual({ id: 'cron', label: 'Crons', group: 'Source', count: 1 });
});

it.each(fixtures.cases)('filters chats as the phone does by %p', ({ chosen, keys }) => {
  const chats = fixtures.chats.map((chat) => ({ ...generalTicket, ...chat }) as Ticket);

  expect(applyFilter(GLOBAL_CONVERSATION_FILTERS, chats, chosen).map(({ key }) => key)).toEqual(
    keys,
  );
});
