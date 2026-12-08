import { expect, it, mock } from 'bun:test';

import { QueryClient } from '@tanstack/react-query';
import { dashboard, generalTicket } from '@visor/shared/home/dashboard.fixture';

import { DASHBOARD_KEY } from '~/web/data/query-keys';

import { openConversation } from './open-conversation';

const chat = {
  ...generalTicket,
  key: 'chat-12345678-1234-4234-8234-123456789abc',
  kind: 'chat' as const,
};

const opened = (repository?: string) => {
  const client = new QueryClient();
  const navigate = mock(async (_options: unknown) => {});

  client.setQueryData(DASHBOARD_KEY, { ...dashboard, chats: [{ ...chat, repository }] });
  openConversation(navigate, client, chat.key);

  return navigate.mock.calls[0]?.[0];
};

it('opens a project chat under Projects and a plain chat in Chat', () => {
  expect(opened('/repo')).toEqual({ to: '/projects/$key', params: { key: chat.key } });
  expect(opened()).toEqual({ to: '/chat/$key', params: { key: chat.key } });
});

it('opens a ticket in Development', () => {
  const client = new QueryClient();
  const navigate = mock(async (_options: unknown) => {});

  client.setQueryData(DASHBOARD_KEY, { ...dashboard, tickets: [generalTicket] });
  openConversation(navigate, client, generalTicket.key);

  expect(navigate.mock.calls[0]?.[0]).toEqual({
    to: '/development/$key',
    params: { key: generalTicket.key },
  });
});
