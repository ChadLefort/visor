import { expect, it } from 'bun:test';

import { dashboard, generalTicket } from '@/web/local-tasks/test-fixtures';
import { isChatKey } from '@/web/router/workspace-state';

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
