import { expect, test } from 'bun:test';

import type { Ticket } from '@visor/shared/chats/ticket';

import { chatTicket, dashboardFixture } from '../backend/conversation.fixture';
import { chatGroups, latestChat } from './chat-groups';

const place = { folder: '/work/shop.worktrees/fix', repository: '/work/shop', name: 'shop' };

const chat = (key: string, changes: Partial<Ticket> = {}): Ticket => ({
  ...chatTicket,
  key,
  repository: '/work/shop',
  updatedAt: '2026-12-01T10:00:00.000Z',
  ...changes,
});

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

  expect(groups.map(({ label, items }) => [label, items.map(({ key }) => key)])).toEqual([
    ['Needs you', ['asks']],
    ['shop', ['newer', 'older', 'worktree']],
    ['Other chats', ['other']],
  ]);
});

test('picks up the last chat of the project the terminal is in', () => {
  expect(latestChat(dashboardFixture({ chats }), place)?.key).toBe('newer');
  expect(latestChat(dashboardFixture({ chats: [] }), place)).toBeUndefined();
});
