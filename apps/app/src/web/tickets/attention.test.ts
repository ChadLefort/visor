import { afterEach, expect, test } from 'bun:test';

import type { Ticket } from '@visor/shared/types';
import { TICKET_STATUS } from '@visor/ui/status-presentation';

import { attentionDetail, attentionPlace, openRemote } from './attention';
import { priorityItems } from './filters';
import type { RemoteItem } from './linked-items';

const chat: Ticket = {
  key: 'chat-1',
  source: 'local',
  kind: 'chat',
  summary: 'Fix the login bug',
  description: '',
  conversationId: 'conversation-1',
  mode: 'manual',
  status: 'waiting',
  stage: 'research',
  stages: [],
  results: [],
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

test("a chat whose chat on another instance waits on the owner is one row, saying who's waiting", () => {
  const asking: Ticket = {
    ...chat,
    unseenCompletion: true,
    remoteWaiting: {
      instance: { url: 'https://glados.example.test', name: 'GLaDOS' },
      chat: { key: 'chat-remote', summary: 'Run the audit' },
      kind: 'question',
    },
  };

  const remote: Ticket = {
    ...chat,
    key: 'chat-remote',
    question: 'Which branch?',
    linkedFrom: {
      instance: { url: 'https://macbook.example.test', name: 'MacBook' },
      chat: { key: 'chat-1', summary: 'Fix the login bug', path: '/chat/chat-1' },
    },
  };

  expect(priorityItems({ tickets: [], chats: [asking, remote] }).waiting).toEqual([asking]);
  expect(attentionDetail(asking)).toBe('GLaDOS asks a question');
});

const page = globalThis as { window?: unknown };

afterEach(() => {
  delete page.window;
});

test('on another instance, that chat is still one row saying who is waiting, and opens the question', async () => {
  const remoteWaiting = {
    instance: { url: 'https://glados.example.test', name: 'GLaDOS' },
    chat: { key: 'chat-remote', summary: 'Run the audit' },
    kind: 'question' as const,
  };

  const instance = { url: 'https://macbook.example.test', name: 'MacBook' };

  // Seen on MacBook, so nothing but the wait keeps it in Needs you.
  const item = {
    key: 'chat-1',
    summary: 'Fix the login bug',
    kind: 'chat' as const,
    status: 'waiting' as const,
    remoteWaiting,
    updatedAt: chat.updatedAt,
    instance,
  } satisfies RemoteItem;

  expect(priorityItems({ tickets: [item] }).waiting).toEqual([item]);
  // The row's mark names MacBook, so its words don't.
  expect(attentionDetail(item)).toBe('GLaDOS asks a question');

  const opened: string[] = [];

  // A desktop window that knows neither instance opens the page in the browser.
  page.window = { visorDesktop: { instances: [] }, open: (url: string) => opened.push(url) };

  // GLaDOS is linked here, so the question opens there; one named by an address that isn't opens
  // the chat on its own instance instead.
  expect(await openRemote(item, (url) => url === remoteWaiting.instance.url)).toBe(true);
  expect(await openRemote(item, () => false)).toBe(true);
  expect(opened).toEqual([
    'https://glados.example.test/chat/chat-remote',
    'https://macbook.example.test/chat/chat-1',
  ]);
});

test('an item names its place by a ticket key only, never a local task or chat id', () => {
  const staged: Ticket = {
    ...chat,
    kind: 'coding',
    key: 'chat-f8ff6bcc-1d2e-4f3a-9b8c-0123456789ab',
  };

  const task: Ticket = { ...staged, key: 'task-0b9e3c1a-5d4f-4a2b-8c6d-0123456789ab' };

  const jira: Ticket = { ...staged, key: 'TEST-428', source: 'jira' };

  expect(attentionPlace(jira)).toBe('TEST-428');
  expect(attentionPlace(staged)).toBeUndefined();
  expect(attentionPlace(task)).toBeUndefined();
  expect(attentionDetail({ ...task, status: 'approval' })).toBe(TICKET_STATUS.approval.label);
});
