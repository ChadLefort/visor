import { expect, test } from 'bun:test';

import { generalTicket } from '../home/dashboard.fixture';
import { archivedGroups, issueEntry, projectEntry, pullEntry } from './palette-entries';

const chat = { ...generalTicket, key: 'chat-1', kind: 'chat', summary: 'Fix the login' } as const;

test('archived chats come before archived tickets, each naming its project, or its key', () => {
  const groups = archivedGroups([
    { ...chat, key: 'PROJ-1', kind: 'coding', summary: 'Portal gun' },
    { ...chat, repository: '/work/site' },
    { ...chat, key: 'chat-2', repository: undefined },
  ]);

  expect(
    groups.map(({ title, entries }) => ({ title, details: entries.map(({ detail }) => detail) })),
  ).toEqual([
    { title: 'Archived chats', details: ['site', 'Chat'] },
    { title: 'Archived tickets', details: ['PROJ-1'] },
  ]);
});

test('what is found says what it is', () => {
  expect(projectEntry({ path: '/work/site', name: 'Site' }).label).toBe('New chat in Site');
  expect(issueEntry({ key: 'PROJ-1', summary: 'Portal gun' }).detail).toBe('PROJ-1');
  expect(pullEntry({ repository: 'acme/site', number: 7, title: 'Login' }).detail).toBe('site#7');
});
