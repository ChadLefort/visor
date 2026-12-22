/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { screen } from '@testing-library/react';
import type { Ticket } from '@visor/shared/chats/ticket';
import { dashboard, generalTicket } from '@visor/shared/home/dashboard.fixture';

import { renderWebComponent } from '~/web/testing/render.fixture';

import { useLiveSnapshot } from './snapshots';

const chat: Ticket = {
  ...generalTicket,
  kind: 'chat',
  key: 'chat-tests',
  workspace: '/repos/bookshop',
};

const Chat = () => <p>{useLiveSnapshot(chat.key).status}</p>;

const openUnreadable = async (ticket: Ticket) => {
  const paths: string[] = [];

  await renderWebComponent(<Chat />, {
    dashboard: { ...dashboard, tickets: [ticket] },
    handleRequest: async (request) => {
      paths.push(new URL(request.url).pathname);

      return Response.json({ error: 'It is stopped.', code: 'unavailable' }, { status: 503 });
    },
  });
  await screen.findByText('error');

  return paths.filter((path) => path.endsWith('/events'));
};

it('streams a chat in a VM only once it can be read', async () => {
  expect(await openUnreadable({ ...chat, workspace: '/in-vm/repos/bookshop' })).toEqual([]);
});

it('streams a chat on this computer from the start', async () => {
  expect(await openUnreadable(chat)).not.toEqual([]);
});
