import { expect, it } from 'bun:test';

import { QueryClient } from '@tanstack/react-query';
import type { Ticket } from '@visor/shared/chats/ticket';
import { dashboard, generalTicket } from '@visor/shared/home/dashboard.fixture';

import { DASHBOARD_KEY } from '~/web/data/query-keys';
import { chatView } from '~/web/router/workspace-state';

import { ARCHIVED_KEY, cachedConversation } from './archive';

const archivedChat = (key: string): Ticket => ({
  ...generalTicket,
  kind: 'chat',
  key,
  conversationId: `conversation-${key}`,
  repository: '/projects/chamber',
  archivedAt: '2026-11-01T09:00:00.000Z',
});

it('finds an archived project chat picked from search or a look-up, so it opens under Projects', () => {
  const client = new QueryClient();
  const found = archivedChat('chat-11111111-1111-4111-8111-111111111111');
  const linked = archivedChat('chat-22222222-2222-4222-8222-222222222222');

  client.setQueryData(DASHBOARD_KEY, dashboard);
  client.setQueryData([...ARCHIVED_KEY, 'match', { q: 'chamber' }], { items: [found], total: 1 });
  client.setQueryData([...ARCHIVED_KEY, 'keys', linked.key], { items: [linked], total: 1 });

  for (const chat of [found, linked]) {
    expect(cachedConversation(client, chat.key)).toEqual(chat);
    expect(chatView(dashboard, chat.key, undefined, cachedConversation(client, chat.key))).toBe(
      'projects',
    );
  }

  expect(cachedConversation(client, 'chat-gone')).toBeUndefined();
});
