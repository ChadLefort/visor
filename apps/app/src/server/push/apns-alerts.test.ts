import { expect, it } from 'bun:test';

import type { Dashboard } from '@visor/shared/dashboard';
import type { Ticket } from '@visor/shared/types';

import { alertMessage, categoryOf, noticeConversation, relayedMessage } from './apns-alerts';

const ticket = (patch: Partial<Ticket>): Ticket => ({
  key: 'PROJ-7',
  source: 'local',
  kind: 'coding',
  summary: 'Add phone pushes',
  description: '',
  conversationId: 'conversation-7',
  mode: 'manual',
  status: 'running',
  stage: 'plan',
  stages: [],
  results: [],
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  ...patch,
});

it('picks the actions that fit what the conversation needs', () => {
  expect(categoryOf(ticket({ status: 'approval' }))).toBe('VISOR_APPROVAL');
  expect(categoryOf(ticket({ status: 'blocked', blocker: 'No access' }))).toBe('VISOR_BLOCKED');
  expect(categoryOf(ticket({ status: 'waiting', question: 'Which one?' }))).toBe('VISOR_QUESTION');
  expect(categoryOf(ticket({ status: 'waiting' }))).toBe('VISOR_FINISHED');
  expect(categoryOf(ticket({ status: 'completed' }))).toBe('VISOR_FINISHED');

  // Its run waits on the owner, which an action here wouldn't reach.
  expect(
    categoryOf(
      ticket({
        status: 'running',
        runsWaiting: [{ key: 'PROJ-7-a', summary: 'Part A', kind: 'approval' }],
      }),
    ),
  ).toBeUndefined();
});

it('finds the conversation a notice opens, a ticket or a chat, and none for a reminder', () => {
  const dashboard = {
    tickets: [ticket({})],
    chats: [ticket({ key: 'chat 1', kind: 'chat' })],
  } as Pick<Dashboard, 'tickets' | 'chats'> as Dashboard;

  expect(noticeConversation(dashboard, '/development/PROJ-7')?.key).toBe('PROJ-7');
  expect(noticeConversation(dashboard, '/chat/chat%201')?.key).toBe('chat 1');
  expect(noticeConversation(dashboard, '/calendar')).toBeUndefined();
});

it('sends a reminder with only its path, and a linked instance’s notice with no actions', () => {
  const notice = {
    title: 'Standup is starting',
    body: 'Calendar',
    path: '/calendar',
    tag: 'event-1',
  };

  expect(alertMessage(notice).payload).toEqual({
    aps: {
      alert: { title: 'Standup is starting', body: 'Calendar' },
      sound: 'default',
      'thread-id': 'event-1',
    },
    path: '/calendar',
  });

  expect(
    relayedMessage(
      { ...notice, title: 'MacBook · Standup is starting' },
      'https://mac.example.com/calendar',
      'https://mac.example.com event-1',
    ),
  ).toEqual({
    type: 'alert',
    collapseId: 'https://mac.example.com event-1',
    payload: {
      aps: {
        alert: { title: 'MacBook · Standup is starting', body: 'Calendar' },
        sound: 'default',
        'thread-id': 'https://mac.example.com event-1',
      },
      url: 'https://mac.example.com/calendar',
    },
  });

  const rexNotice = {
    title: 'Antigravity needs approval · visor',
    body: '$ bun run test',
    path: '/rex/session%3A1/block%3A2',
    tag: 'rex:block:2',
    category: 'VISOR_REX_APPROVAL' as const,
  };

  expect(alertMessage(rexNotice).payload).toEqual({
    aps: {
      alert: { title: rexNotice.title, body: rexNotice.body },
      sound: 'default',
      'thread-id': 'rex:block:2',
      category: 'VISOR_REX_APPROVAL',
    },
    path: rexNotice.path,
  });

  expect(
    relayedMessage(
      { ...rexNotice, title: `MacBook · ${rexNotice.title}` },
      `https://mac.example.com${rexNotice.path}`,
      `https://mac.example.com ${rexNotice.tag}`,
    ).payload,
  ).toEqual({
    aps: {
      alert: { title: `MacBook · ${rexNotice.title}`, body: rexNotice.body },
      sound: 'default',
      'thread-id': `https://mac.example.com ${rexNotice.tag}`,
      category: 'VISOR_REX_APPROVAL',
    },
    url: `https://mac.example.com${rexNotice.path}`,
  });
});
