import { expect, it } from 'bun:test';

import type { Dashboard } from '@visor/shared/dashboard';
import { priorityItems } from '@visor/shared/priority';
import type { Ticket } from '@visor/shared/types';

import { sidebarItems, TICKET_FILTERS } from './filters';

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
        expect(TICKET_FILTERS[0]!.test(item as Ticket)).toBe(expected);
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

it('leaves chats that need you or run in Projects too, and keeps them out of the other views', () => {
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

  const projects = sidebarItems(dashboard, 'projects');

  expect(projects.priority.working.map(({ key }) => key)).toEqual(['chat-running']);
  expect(projects.priority.waiting.map(({ key }) => key)).toEqual(['chat-blocked']);
  expect([...projects.excluded].toSorted()).toEqual(['chat-pinned', 'chat-snoozed']);
  expect([...sidebarItems(dashboard, 'chat').excluded].toSorted()).toEqual([
    'chat-blocked',
    'chat-pinned',
    'chat-running',
    'chat-snoozed',
  ]);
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
        // Not delivered there, or Visor's own turn since.
        { ...chat, ...state, key: 'chat-discord-missed', origin: 'discord' },
        // The morning report also goes to Discord, and still needs the owner here.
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

      expect(row && TICKET_FILTERS[0]!.test(row)).toBe(false);
      // Left out of Needs you, it's the chat list's to show.
      expect(excluded.has(key)).toBe(false);
    }
  }
});
