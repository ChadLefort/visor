import { expect, it } from 'bun:test';

import { dashboard, generalTicket } from '@visor/shared/home/dashboard.fixture';

import { isChatKey, movedItemView } from '~/web/router/workspace-state';

it('a chat whose local task started is a ticket, and a ticket continued as a chat is a chat', () => {
  const chat = 'chat-12345678-1234-4234-8234-123456789abc';
  const started = { ...dashboard, tickets: [{ ...generalTicket, key: chat }] };

  const continued = {
    ...dashboard,
    chats: [{ ...generalTicket, key: 'PROJ-1', kind: 'chat' as const }],
  };

  expect(isChatKey(dashboard, chat)).toBe(true);
  expect(isChatKey(undefined, chat)).toBe(true);
  expect(isChatKey(started, chat)).toBe(false);
  expect(isChatKey(continued, 'PROJ-1')).toBe(true);
  expect(isChatKey(dashboard, 'PROJ-1')).toBe(false);
});

// A link from another instance can name a project's chat under Chat; it moves to Projects.
it('moves a conversation open in a view that doesn’t hold it to the one that does', () => {
  const key = 'chat-12345678-1234-4234-8234-123456789abc';
  const chat = { ...generalTicket, key, kind: 'chat' as const };
  const project = { ...dashboard, chats: [{ ...chat, repository: '/work/homelab' }] };
  const plain = { ...dashboard, chats: [chat] };

  expect(movedItemView(project, key, 'chat')).toBe('projects');
  expect(movedItemView(project, key, 'projects')).toBeUndefined();
  expect(movedItemView(plain, key, 'projects')).toBe('chat');
  expect(movedItemView(plain, key, 'chat')).toBeUndefined();
  expect(movedItemView(plain, key, 'conversation')).toBe('chat');
});
