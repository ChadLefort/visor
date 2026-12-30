import { expect, test } from 'bun:test';

import type { GithubPull } from '@visor/shared/github/github';
import type { Dashboard } from '@visor/shared/home/dashboard';

import { openChat } from '../app/chat-driver.fixture';
import { chatTicket, conversationFixture, dashboardFixture } from '../backend/conversation.fixture';

const issue = {
  key: 'PROJ-7',
  summary: 'Login loops on Safari',
  status: 'To Do',
  type: 'Bug',
  priority: 'High',
  updated: '2026-12-01T00:00:00.000Z',
};

const pull: GithubPull = {
  repository: 'aperture/portals',
  number: 12,
  title: 'Keep the login path',
  url: 'https://github.com/aperture/portals/pull/12',
  author: 'chell',
  draft: false,
  state: 'open',
  branch: 'login',
  base: 'main',
  additions: 3,
  deletions: 1,
  review: 'none',
  mergeable: 'mergeable',
  checks: 'passed',
  labels: [],
  updatedAt: '2026-12-01T00:00:00.000Z',
  stage: 'review',
  statusLabel: 'In review',
  standing: 'waiting',
  reviewStanding: 'attention',
};

const archived = [
  { ...chatTicket, key: 'PROJ-3', kind: 'coding', summary: 'Login form colors' },
  { ...chatTicket, key: 'chat-9', summary: 'Old login chat', repository: '/work/site' },
];

const ANSWERS = {
  '/api/chats': { key: 'chat-2' },
  '/api/conversations/archived': { items: archived, total: 2 },
  '/api/jira/issues/search': [issue],
  '/api/github/pulls/search': [pull],
  '/api/jira/issues/PROJ-7': {
    ...issue,
    viewer: 'chell',
    description: 'It never lands.',
    descriptionEditable: true,
    labels: [],
    subtasks: [],
    comments: [],
  },
};

const search = async (
  query: string,
  changes: Partial<Dashboard> = {},
  answers: Record<string, unknown> = {},
) => {
  const chat = await openChat(
    conversationFixture(),
    { ...ANSWERS, ...answers },
    dashboardFixture({ projects: [{ path: '/work/site', name: 'Login site' }], ...changes }),
  );

  await chat.sees('Reply to Visor...');
  await chat.press('p', { ctrl: true });
  await chat.sees('Switch chats, find work or run a command');
  await chat.searchFor(query);

  return chat;
};

test('finds archived chats, projects, Jira tickets and pull requests, in the order the web has them', async () => {
  const { sees, rowOf } = await search('login');

  await sees('Login loops on Safari');
  await sees('Keep the login path');

  const rows = [
    await rowOf('Archived chats'),
    await rowOf('Old login chat'),
    await rowOf('Archived tickets'),
    await rowOf('Login form colors'),
    await rowOf('New chat in Login site'),
    await rowOf('Login loops on Safari'),
    await rowOf('Keep the login path'),
  ];

  expect(rows).toEqual(rows.toSorted((a, b) => a - b));
});

test('finds an open chat by the ticket it links, before the ticket itself', async () => {
  const linked = {
    ...chatTicket,
    key: 'chat-5',
    summary: 'Safari trouble',
    linkedTickets: [{ key: 'PROJ-7', summary: 'Login loops on Safari' }],
  };

  const { sees, rowOf } = await search('proj-7', { chats: [chatTicket, linked] });

  await sees('Login loops on Safari');
  expect(await rowOf('Safari trouble')).toBeLessThan(await rowOf('Login loops on Safari'));
});

test('keeps the rows of the last search until the next answer, and opens none of them', async () => {
  const { promise, resolve } = Promise.withResolvers<object>();

  const { sees, gone, type, click, enter, frame } = await search(
    'old',
    {},
    {
      '/api/conversations/archived': () => promise,
      '/api/conversations/archived?q=old': { items: archived, total: 2 },
      '/api/jira/issues/search': () => promise.then(() => []),
      '/api/jira/issues/search?q=old': [issue],
      '/api/github/pulls/search': () => promise.then(() => []),
      '/api/github/pulls/search?q=old': [pull],
    },
  );

  await sees('Keep the login path');
  await type(' zebra');
  await sees('old zebra');
  await enter();
  await click('Login loops on Safari');
  await click('Keep the login path');
  await click('Old login chat');
  expect(await frame()).toContain('Old login chat');
  expect(await frame()).toContain('Switch chats, find work or run a command');
  resolve({ items: [], total: 0 });
  await sees('Nothing matches.');
  await gone('Old login chat');
});

test('a ticket opens its details, and a pull request its page', async () => {
  const { click, sees, press, searchFor } = await search('login');

  await sees('Old login chat');
  await sees('Keep the login path');

  await click('Login loops on Safari');
  await sees('It never lands.');
  await press('ESCAPE');
  await sees('Your tickets and todos');
  await press('ESCAPE');
  await sees('Reply to Visor...');
  await press('p', { ctrl: true });
  await sees('Switch chats, find work or run a command');
  await searchFor('login');
  await sees('Old login chat');
  await sees('Login loops on Safari');
  await click('Keep the login path');
  await sees('Screen of aperture/portals#12');
});

test('starts a new chat in the project picked', async () => {
  const { click, sees, enter, type, posted } = await search('new chat in');

  await click('New chat in Login site');
  await sees('Login site');
  await type('Hello');
  await enter();
  expect(await posted('/api/chats')).toMatchObject({
    content: 'Hello',
    folder: '/work/site',
  });
});

test('leaves out Jira when its page is off', async () => {
  const { sees, frame } = await search('login', { sidebar: { off: ['jira'] } });

  await sees('Keep the login path');
  expect(await frame()).not.toContain('Login loops on Safari');
});

test('the Space menu stays inside a small window', async () => {
  const { press, resize, sees } = await openChat(conversationFixture());

  await sees('Fix the login redirect');
  await resize(50, 16);
  await press('ESCAPE');
  await press(' ');
  await sees('o → ');
  await sees('q → ');
  await press('ESCAPE');
  await resize(40, 6);
  await press(' ');
  await sees('V I S O R');
});
