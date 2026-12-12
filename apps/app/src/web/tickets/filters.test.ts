import { expect, it } from 'bun:test';

import { CONVERSATION_FILTERS, keepsConversation } from '@visor/shared/chats/chat-filters';
import type { Ticket } from '@visor/shared/chats/ticket';
import type { Dashboard } from '@visor/shared/home/dashboard';
import { priorityItems } from '@visor/shared/needs-you/priority';

import { sidebarItems } from './filters';

it('distinguishes quiet chats, quiet stages, unread answers and owner decisions', () => {
  const statuses = ['running', 'waiting', 'approval', 'blocked', 'stopped', 'completed'] as const;
  const kinds = ['coding', 'general', 'chat'] as const;

  for (const kind of kinds) {
    for (const status of statuses) {
      for (const unseenCompletion of [undefined, true] as const) {
        const item = { kind, status, unseenCompletion, updatedAt: '' };

        const expected =
          Boolean(unseenCompletion) ||
          status === 'approval' ||
          status === 'blocked' ||
          (kind !== 'chat' && status === 'waiting');

        const priority = priorityItems({ tickets: [item] });

        expect(priority.waiting.length).toBe(Number(expected));
        expect(priority.working.length).toBe(Number(status === 'running' && !expected));
        expect(keepsConversation(CONVERSATION_FILTERS.attention, item as Ticket)).toBe(expected);
      }
    }
  }
});

it('keeps an archived chat the dashboard has while it runs out of every list, and an archived pin out of Pinned', () => {
  const chat: Ticket = {
    key: 'chat-running',
    source: 'local',
    kind: 'chat',
    summary: 'Check the chamber lights',
    description: '',
    conversationId: 'conversation-running',
    mode: 'manual',
    status: 'running',
    stage: 'research',
    stages: [],
    results: [],
    createdAt: '2026-11-12T08:00:00.000Z',
    updatedAt: '2026-11-12T09:00:00.000Z',
    archivedAt: '2026-11-12T08:30:00.000Z',
  };

  const { priority, pins, excluded } = sidebarItems({
    tickets: [],
    chats: [chat],
    pins: [
      { kind: 'item', key: 'chat-running' },
      { kind: 'item', key: 'chat-archived-idle' },
      { kind: 'project', path: '/projects/chamber' },
    ],
    jira: { enabled: false, baseline: false },
    archivedCount: 2,
    doneTodos: 0,
    capabilities: { chrome: false },
  });

  expect([...priority.waiting, ...priority.working, ...priority.snoozed]).toEqual([]);
  expect(excluded.has('chat-running')).toBe(true);
  expect(pins).toEqual([{ kind: 'project', path: '/projects/chamber' }]);
});

it('keeps chats that need you, run, wait snoozed or are pinned out of the lists in every view', () => {
  const chat = (key: string, status: Ticket['status'], updatedAt: string): Ticket => ({
    key,
    source: 'local',
    kind: 'chat',
    summary: key,
    description: '',
    conversationId: `conversation-${key}`,
    mode: 'manual',
    status,
    stage: 'research',
    stages: [],
    results: [],
    createdAt: '2026-11-12T08:00:00.000Z',
    updatedAt,
    repository: '/projects/chamber',
  });

  const dashboard: Dashboard = {
    tickets: [],
    chats: [
      chat('chat-running', 'running', '2026-11-12T09:00:00.000Z'),
      chat('chat-blocked', 'blocked', '2026-11-12T09:01:00.000Z'),
      chat('chat-snoozed', 'running', '2026-11-12T09:02:00.000Z'),
      chat('chat-pinned', 'completed', '2026-11-12T09:03:00.000Z'),
    ].map((item) =>
      item.key === 'chat-snoozed' ? { ...item, snoozedUntil: '2099-01-01T00:00:00.000Z' } : item,
    ),
    pins: [{ kind: 'item', key: 'chat-pinned' }],
    jira: { enabled: false, baseline: false },
    archivedCount: 0,
    doneTodos: 0,
    capabilities: { chrome: false },
  };

  const work = sidebarItems(dashboard, 'work');

  expect(work.priority.working.map(({ key }) => key)).toEqual(['chat-running']);
  expect(work.priority.waiting.map(({ key }) => key)).toEqual(['chat-blocked']);

  for (const view of ['chat', 'work'] as const) {
    expect([...sidebarItems(dashboard, view).excluded].toSorted()).toEqual([
      'chat-blocked',
      'chat-pinned',
      'chat-running',
      'chat-snoozed',
    ]);
  }
});

it('keeps a reply that reached the owner on Home Assistant or Discord out of Needs you and in the chat list', () => {
  const chat: Ticket = {
    key: 'chat-mine',
    source: 'local',
    kind: 'chat',
    summary: 'Plan the week',
    description: '',
    conversationId: 'conversation-mine',
    mode: 'manual',
    status: 'waiting',
    stage: 'research',
    stages: [],
    results: [],
    createdAt: '2026-11-12T08:00:00.000Z',
    updatedAt: '2026-11-12T09:00:00.000Z',
  };

  for (const state of [
    { unseenCompletion: true },
    { question: 'Which light?' },
    { status: 'blocked' },
  ] as const) {
    const there = { ...state, repliedThere: true } as const;

    const dashboard = {
      tickets: [],
      chats: [
        { ...chat, ...state },
        { ...chat, ...there, key: 'chat-voice', origin: 'voice' },
        { ...chat, ...there, key: 'chat-discord', origin: 'discord' },
        { ...chat, ...state, key: 'chat-discord-missed', origin: 'discord' },
        { ...chat, ...there, key: 'chat-cron', origin: 'cron' },
      ],
      jira: { enabled: false, baseline: false },
      archivedCount: 0,
      doneTodos: 0,
      capabilities: { chrome: false },
    } satisfies Dashboard;

    const { priority, excluded } = sidebarItems(dashboard);
    const waiting = ['chat-mine', 'chat-discord-missed', 'chat-cron'];

    expect(priority.waiting.map(({ key }) => key).sort()).toEqual(waiting.sort());
    expect(priority.working).toEqual([]);

    for (const key of ['chat-voice', 'chat-discord']) {
      const row = dashboard.chats.find((item) => item.key === key);

      expect(row && keepsConversation(CONVERSATION_FILTERS.attention, row)).toBe(false);
      expect(excluded.has(key)).toBe(false);
    }
  }
});
