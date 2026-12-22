import { expect, test } from 'bun:test';

import type { Ticket } from '@visor/shared/chats/ticket';

import { chatTicket, dashboardFixture } from '../backend/conversation.fixture';
import { chatGroups, latestChat, showsRuns } from './chat-groups';
import type { ChatGroup } from './chat-groups';

const place = { folder: '/work/shop.worktrees/fix', repository: '/work/shop', name: 'shop' };

const chat = (key: string, changes: Partial<Ticket> = {}): Ticket => ({
  ...chatTicket,
  key,
  repository: '/work/shop',
  updatedAt: '2026-12-01T10:00:00.000Z',
  ...changes,
});

const listed = ({ label, rows }: ChatGroup) => [label, rows.map(({ id }) => id)];

const chats = [
  chat('older'),
  chat('newer', { updatedAt: '2026-12-01T12:00:00.000Z' }),
  chat('asks', { question: 'Which one?' }),
  chat('other', { repository: '/work/blog', updatedAt: '2026-12-01T13:00:00.000Z' }),
  chat('worktree', { repository: '/elsewhere', workspace: place.folder }),
  chat('away', { archivedAt: '2026-12-01T11:00:00.000Z' }),
];

test('puts each chat in one group, what waits on the owner first', () => {
  const groups = chatGroups(dashboardFixture({ chats }), place);

  expect(groups.map(listed)).toEqual([
    ['Needs you', ['asks']],
    ['shop', ['older', 'newer', 'worktree']],
    ['blog', ['other']],
  ]);
});

test('lists pinned chats in the order they were pinned, bar one that waits or sleeps', () => {
  const pins = ['other', 'asleep', 'older', 'asks', 'gone'].map((key) => ({
    kind: 'item' as const,
    key,
  }));

  const asleep = chat('asleep', { snoozedUntil: '2099-01-01T00:00:00.000Z' });
  const groups = chatGroups(dashboardFixture({ chats: [...chats, asleep], pins }), place);

  expect(groups.map(listed)).toEqual([
    ['Needs you', ['asks']],
    ['Pinned', ['other', 'older']],
    ['shop', ['newer', 'worktree']],
    ['Snoozed', ['asleep']],
  ]);
});

test('picks up the last chat of the project the terminal is in', () => {
  expect(latestChat(dashboardFixture({ chats }), place)?.key).toBe('newer');
  expect(latestChat(dashboardFixture({ chats: [] }), place)).toBeUndefined();
});

test('lists a run under the chat that started it, unless that chat is gone', () => {
  const runs = [
    chat('run', { runOf: { key: 'older', summary: 'Older', state: 'working' } }),
    chat('orphan', { runOf: { key: 'away', summary: 'Away' } }),
  ];

  const [, here] = chatGroups(dashboardFixture({ chats: [...chats, ...runs] }), place);

  expect(here && listed(here)).toEqual(['shop', ['older', 'newer', 'orphan', 'worktree']]);
  expect(here?.runs.get('older')?.map(({ key }) => key)).toEqual(['run']);
});

test('unfolds the runs while one works, or while the chat or one of them is open', () => {
  const parent = chat('older');

  const run = (state: 'working' | 'handed-back') => [
    chat('run', { runOf: { key: 'older', summary: 'Older', state } }),
  ];

  expect(showsRuns(parent, run('working'))).toBe(true);
  expect(showsRuns(parent, run('handed-back'))).toBe(false);
  expect(showsRuns(parent, run('handed-back'), 'older')).toBe(true);
  expect(showsRuns(parent, run('handed-back'), 'run')).toBe(true);
});

const PROJECTS = [
  { path: '/work/blog', name: 'Blog' },
  { path: '/work/shop', name: 'Shop' },
  { path: '/work/empty', name: 'Empty' },
];

test('groups other chats by project in the saved order, the project here first', () => {
  const others = [
    chat('tool', { repository: '/work/tools' }),
    chat('loose', { repository: undefined }),
    chat('ticket', { repository: undefined, kind: 'coding', status: 'running' }),
  ];

  const dashboard = dashboardFixture({ chats: [...chats, ...others], projects: PROJECTS });

  expect(chatGroups(dashboard, place).map(listed)).toEqual([
    ['Needs you', ['asks']],
    ['Shop', ['older', 'newer', 'worktree']],
    ['Chats', ['loose']],
    ['Unsorted', ['ticket']],
    ['Blog', ['other']],
    ['tools', ['tool']],
  ]);
});
