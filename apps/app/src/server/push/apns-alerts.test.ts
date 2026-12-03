import { expect, it } from 'bun:test';

import type { Dashboard } from '@visor/shared/home/dashboard';
import type { Ticket } from '@visor/shared/types';

import {
  alertMessage,
  alertRequest,
  categoryOf,
  noticeConversation,
  relayedMessage,
} from './apns-alerts';
import { envelopeKey, openEnvelope } from './envelope.fixture';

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

  expect(
    categoryOf(
      ticket({
        status: 'running',
        runsWaiting: [{ key: 'PROJ-7-a', summary: 'Part A', kind: 'approval' }],
      }),
    ),
  ).toBeUndefined();
});

it('gives a conversation’s alert for a waiting run no actions, but a category so a swipe away is heard', () => {
  const waiting = ticket({
    status: 'running',
    runsWaiting: [{ key: 'PROJ-7-a', summary: 'Part A', kind: 'approval' }],
  });

  const notice = { title: 'PROJ-7', body: 'Part A waits', path: '/development/PROJ-7', tag: 't' };

  expect(alertMessage(notice, waiting).content.category).toBe('VISOR_NOTICE');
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
    content: {
      id: 'event-1',
      title: 'Standup is starting',
      body: 'Calendar',
      threadId: 'event-1',
      category: 'VISOR_NOTICE',
      path: '/calendar',
    },
  });

  expect(
    relayedMessage(
      { ...notice, title: 'MacBook · Standup is starting' },
      'https://mac.example.com/calendar',
      'https://mac.example.com event-1',
    ),
  ).toEqual({
    collapseId: 'https://mac.example.com event-1',
    content: {
      id: 'https://mac.example.com event-1',
      category: 'VISOR_NOTICE',
      title: 'MacBook · Standup is starting',
      body: 'Calendar',
      threadId: 'https://mac.example.com event-1',
      url: 'https://mac.example.com/calendar',
    },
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

  expect(alertMessage(rexNotice).content).toMatchObject({
    category: 'VISOR_REX_APPROVAL',
    path: rexNotice.path,
    promptId: rexNotice.promptId,
  });

  const relayed = relayedMessage(
    rexNotice,
    `https://mac.example.com${rexNotice.path}`,
    `https://mac.example.com ${rexNotice.tag}`,
  );

  expect(relayed.content).toMatchObject({
    category: 'VISOR_REX_APPROVAL',
    url: `https://mac.example.com${rexNotice.path}`,
    promptId: rexNotice.promptId,
  });
  expect(relayed.content.path).toBeUndefined();
});

it('names the stage an approval asks for, and no stage on any other notice', () => {
  const notice = {
    title: 'Add phone pushes',
    body: 'Plan is ready',
    path: '/development/PROJ-7',
    tag: 'a',
  };

  expect(alertMessage(notice, ticket({ status: 'approval', stage: 'plan' })).content).toMatchObject(
    { key: 'PROJ-7', stage: 'plan', category: 'VISOR_APPROVAL' },
  );
  expect(alertMessage(notice, ticket({ status: 'blocked', stage: 'plan' })).content.stage).toBe(
    undefined,
  );
});

it('seals an alert for one phone, good for a day, and addresses it with that phone’s credential', () => {
  const phone = {
    token: 'ab'.repeat(32),
    environment: 'development' as const,
    relayCredential: 'c'.repeat(43),
    pushKey: Buffer.alloc(32, 7).toString('base64url'),
    registeredAt: '2026-11-27T00:00:00.000Z',
  };

  const now = Date.parse('2026-11-27T12:00:00Z');

  const alert = alertMessage(
    { title: 'Add phone pushes', body: 'Plan is ready', path: '/development/PROJ-7', tag: 'a' },
    ticket({ status: 'approval', stage: 'plan' }),
  );

  const { enc, ...addressed } = alertRequest(alert, phone, now);

  expect(addressed).toEqual({
    type: 'alert',
    token: phone.token,
    environment: 'development',
    credential: phone.relayCredential,
    collapseId: expect.stringMatching(/^[\w-]{43}$/),
  });

  const otherPhone = { ...phone, pushKey: Buffer.alloc(32, 8).toString('base64url') };

  expect(alertRequest(alert, phone, now + 1000).collapseId).toBe(addressed.collapseId);
  expect(alertRequest(alert, otherPhone, now).collapseId).not.toBe(addressed.collapseId);
  expect(openEnvelope(enc, envelopeKey(phone.pushKey))).toEqual({
    title: 'Add phone pushes',
    body: 'Plan is ready',
    threadId: 'PROJ-7',
    category: 'VISOR_APPROVAL',
    key: 'PROJ-7',
    stage: 'plan',
    path: '/development/PROJ-7',
    id: 'a',
    exp: now / 1000 + 24 * 60 * 60,
  });
});
