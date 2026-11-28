import { expect, it } from 'bun:test';

import type { Dashboard } from '@visor/shared/dashboard';
import type { Ticket } from '@visor/shared/types';

import {
  alertMessage,
  categoryOf,
  noticeConversation,
  relayedMessage,
  signedAlert,
} from './apns-alerts';
import { signatureOf } from './signature';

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

  expect(alertMessage(notice)).toEqual({
    collapseId: 'event-1',
    aps: {
      alert: { title: 'Standup is starting', body: 'Calendar' },
      sound: 'default',
      'thread-id': 'event-1',
    },
    fields: { path: '/calendar' },
  });

  expect(
    relayedMessage(
      { ...notice, title: 'MacBook · Standup is starting' },
      'https://mac.example.com/calendar',
      'https://mac.example.com event-1',
    ),
  ).toEqual({
    collapseId: 'https://mac.example.com event-1',
    aps: {
      alert: { title: 'MacBook · Standup is starting', body: 'Calendar' },
      sound: 'default',
      'thread-id': 'https://mac.example.com event-1',
    },
    fields: { url: 'https://mac.example.com/calendar' },
  });
});

it('keeps a terminal notice’s actions and the prompt they answer, here and from a linked instance', () => {
  const rexNotice = {
    title: 'Antigravity needs approval · visor',
    body: '$ bun run test',
    path: '/rex/session%3A1/block%3A2',
    tag: 'rex:block:2',
    category: 'VISOR_REX_APPROVAL' as const,
    promptId: '0123456789abcdef',
  };

  const own = alertMessage(rexNotice);

  expect(own.aps.category).toBe('VISOR_REX_APPROVAL');
  expect(own.fields).toEqual({ path: rexNotice.path, promptId: rexNotice.promptId });

  const relayed = relayedMessage(
    rexNotice,
    `https://mac.example.com${rexNotice.path}`,
    `https://mac.example.com ${rexNotice.tag}`,
  );

  expect(relayed.aps.category).toBe('VISOR_REX_APPROVAL');
  expect(relayed.fields).toEqual({
    url: `https://mac.example.com${rexNotice.path}`,
    promptId: rexNotice.promptId,
  });
});

it('names the stage an approval asks for, and no stage on any other notice', () => {
  const notice = {
    title: 'Add phone pushes',
    body: 'Plan is ready',
    path: '/development/PROJ-7',
    tag: 'a',
  };

  expect(alertMessage(notice, ticket({ status: 'approval', stage: 'plan' })).fields).toEqual({
    key: 'PROJ-7',
    stage: 'plan',
    path: '/development/PROJ-7',
  });
  expect(alertMessage(notice, ticket({ status: 'blocked', stage: 'plan' })).fields).toEqual({
    key: 'PROJ-7',
    path: '/development/PROJ-7',
  });
});

it('signs an alert for one phone over everything the phone acts on, good for a day', () => {
  const pushKey = Buffer.alloc(32, 7).toString('base64url');
  const now = Date.parse('2026-11-27T12:00:00Z');

  const alert = alertMessage(
    { title: 'Add phone pushes', body: 'Plan is ready', path: '/development/PROJ-7', tag: 'a' },
    ticket({ status: 'approval', stage: 'plan' }),
  );

  const { payload, collapseId, type } = signedAlert(alert, pushKey, now);
  const exp = now / 1000 + 24 * 60 * 60;

  expect({ type, collapseId }).toEqual({ type: 'alert', collapseId: 'a' });
  expect(payload).toEqual({
    aps: alert.aps,
    key: 'PROJ-7',
    stage: 'plan',
    path: '/development/PROJ-7',
    exp,
    sig: signatureOf(
      {
        category: 'VISOR_APPROVAL',
        exp,
        key: 'PROJ-7',
        path: '/development/PROJ-7',
        stage: 'plan',
      },
      pushKey,
    ),
  });

  // The buttons a notice shows are signed with it, so one can't be dressed as another.
  const plain = signedAlert({ ...alert, aps: { ...alert.aps, category: undefined } }, pushKey, now);

  expect(plain.payload.sig).not.toBe(payload.sig);
});
