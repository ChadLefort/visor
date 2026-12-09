import { expect, it } from 'bun:test';

import { priorityItems } from '@visor/shared/needs-you/priority';

import { cronSidebar } from './sidebar-conversations';
import { cronFixture, cronSidebarDashboard } from './sidebar-conversations.fixture';

it('joins only existing run chats and keeps real run times separate from later chat activity', () => {
  const { attention, recent } = cronSidebar(cronSidebarDashboard, '');

  expect([...attention, ...recent].map(({ chat }) => chat.key)).toEqual([
    'chat-blocked',
    'chat-active',
    'chat-project',
    'chat-answer',
    'chat-old',
  ]);
  expect(recent[1]?.name).toBe('Morning briefing');
  expect(recent[1]?.run?.at).toBe('2026-05-04T09:00:00Z');
  expect(recent[1]?.chat.updatedAt).toBe('2026-05-20T12:00:00Z');
  expect(recent[0]?.run).toBeUndefined();
  expect(recent[0]?.chat.createdAt).toBe('2026-05-05T09:00:01Z');
});

it('puts actual approval, blocker and failed-run conversations first, not ordinary answered chats', () => {
  const result = cronSidebar(cronSidebarDashboard, '');

  expect(result.attention.map(({ chat }) => chat.key)).toEqual(['chat-blocked']);
  expect(result.recent.map(({ chat }) => chat.key)).toEqual([
    'chat-active',
    'chat-project',
    'chat-answer',
    'chat-old',
  ]);

  const failed = cronSidebar(
    {
      ...cronSidebarDashboard,
      crons: [
        {
          ...cronFixture,
          runs: [
            { at: '2026-05-03T09:00:00Z', status: 'failed', chat: 'chat-answer' },
            { at: '2026-05-04T09:00:00Z', status: 'started', chat: 'chat-project' },
          ],
        },
      ],
      chats: cronSidebarDashboard.chats?.map((chat) =>
        chat.key === 'chat-project' ? { ...chat, status: 'approval' } : chat,
      ),
    },
    '',
  );

  expect(failed.attention.map(({ chat }) => chat.key)).toEqual([
    'chat-project',
    'chat-answer',
    'chat-blocked',
  ]);
});

it('filters only these cron conversations by cron name, run time, project and actual state', () => {
  expect(cronSidebar(cronSidebarDashboard, 'morning').total).toBe(3);
  expect(cronSidebar(cronSidebarDashboard, '2026-05-03').recent[0]?.chat.key).toBe('chat-answer');
  expect(
    cronSidebar(cronSidebarDashboard, '/fixture-project', ['working']).recent[0]?.chat.key,
  ).toBe('chat-project');
  expect(cronSidebar(cronSidebarDashboard, '', ['attention']).recent).toEqual([]);
  expect(
    cronSidebar(cronSidebarDashboard, '', ['answered']).recent.map(({ chat }) => chat.key),
  ).toEqual(['chat-answer', 'chat-old']);
  expect(
    cronSidebar(cronSidebarDashboard, '', ['working', 'answered']).recent.map(
      ({ chat }) => chat.key,
    ),
  ).toEqual(['chat-active', 'chat-project', 'chat-answer', 'chat-old']);
  expect(cronSidebar(cronSidebarDashboard, 'unrelated').total).toBe(0);
  expect(cronSidebar(undefined, '').recent).toEqual([]);
});

it('shows a conversation once even if run history contains duplicate links, with newest real metadata', () => {
  const { attention, recent } = cronSidebar(
    {
      ...cronSidebarDashboard,
      crons: [
        cronFixture,
        {
          ...cronFixture,
          name: 'Newest linked name',
          runs: [{ at: '2026-05-06T09:00:00Z', status: 'started', chat: 'chat-answer' }],
        },
      ],
    },
    '',
  );

  const items = [...attention, ...recent];

  expect(items.filter(({ chat }) => chat.key === 'chat-answer')).toHaveLength(1);
  expect(recent[0]?.name).toBe('Newest linked name');
});

it('claims shared attention once while retaining cron search and contextual filter counts', () => {
  const waiting = priorityItems(cronSidebarDashboard).waiting;
  const excluded = new Set(waiting.map(({ key }) => key));
  const result = cronSidebar(cronSidebarDashboard, '', undefined, excluded);

  const keys = [
    ...waiting.map(({ key }) => key),
    ...result.attention.map(({ chat }) => chat.key),
    ...result.recent.map(({ chat }) => chat.key),
  ];

  expect(new Set(keys).size).toBe(keys.length);
  expect(result.attention).toEqual([]);
  expect(result.recent.map(({ chat }) => chat.key)).toEqual([
    'chat-active',
    'chat-project',
    'chat-old',
  ]);
  expect(result.total).toBe(5);
  expect(result.matching).toBe(5);
  expect(result.options.map(({ id, count }) => [id, count])).toEqual([
    ['attention', 1],
    ['working', 2],
    ['answered', 2],
  ]);

  const searched = cronSidebar(cronSidebarDashboard, 'morning', undefined, excluded);

  expect(searched.total).toBe(3);
  expect(searched.recent.map(({ chat }) => chat.key)).toEqual(['chat-project']);
  expect(searched.options.map(({ id, count }) => [id, count])).toEqual([
    ['attention', 1],
    ['working', 1],
    ['answered', 1],
  ]);

  const sharedOnly = cronSidebar(cronSidebarDashboard, 'morning', ['answered'], excluded);

  expect(sharedOnly.recent).toEqual([]);
  expect(sharedOnly.matching).toBe(1);
  expect(cronSidebar(cronSidebarDashboard, 'no matching cron', undefined, excluded).matching).toBe(
    0,
  );
});

it('retains failed-run attention that the shared section does not claim', () => {
  const data = {
    ...cronSidebarDashboard,
    crons: [
      ...(cronSidebarDashboard.crons ?? []),
      {
        ...cronFixture,
        id: 'failed',
        runs: [{ at: '2026-05-01T08:00:00Z', status: 'failed' as const, chat: 'chat-old' }],
      },
    ],
  };

  const excluded = new Set(priorityItems(data).waiting.map(({ key }) => key));
  const result = cronSidebar(data, '', undefined, excluded);

  expect(excluded.has('chat-old')).toBe(false);
  expect(result.attention.map(({ chat }) => chat.key)).toEqual(['chat-old']);
  expect(result.recent.map(({ chat }) => chat.key)).toEqual(['chat-active', 'chat-project']);
});

it('retains malformed timestamps as unknown rather than inventing a run time or throwing', () => {
  const { recent } = cronSidebar(
    {
      ...cronSidebarDashboard,
      crons: [
        { ...cronFixture, runs: [{ at: 'bad-time', status: 'started', chat: 'chat-answer' }] },
      ],
    },
    '',
  );

  expect(recent.at(-1)?.run?.at).toBe('bad-time');
});
