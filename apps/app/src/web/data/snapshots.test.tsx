/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { act, screen, waitFor } from '@testing-library/react';
import type { Ticket } from '@visor/shared/chats/ticket';
import { dashboard, generalTicket } from '@visor/shared/home/dashboard.fixture';

import { PaneContext } from '~/web/panes/window/pane-window';
import { splitTabs } from '~/web/panes/window/split.fixture';
import { renderWebComponent } from '~/web/testing/render.fixture';

import { useLiveSnapshot } from './snapshots';

const chat: Ticket = {
  ...generalTicket,
  kind: 'chat',
  key: 'chat-tests',
  workspace: '/repos/bookshop',
};

const Chat = () => <p>{useLiveSnapshot(chat.key).status}</p>;

const openUnreadable = async (ticket: Ticket, status = 'error') => {
  const paths: string[] = [];

  await renderWebComponent(<Chat />, {
    dashboard: { ...dashboard, tickets: [ticket] },
    handleRequest: async (request) => {
      paths.push(new URL(request.url).pathname);

      return Response.json({ error: 'It is stopped.', code: 'unavailable' }, { status: 503 });
    },
  });
  await screen.findByText(status);

  return paths.filter((path) => path.endsWith('/events'));
};

it('streams a chat in a VM only once it can be read', async () => {
  expect(await openUnreadable({ ...chat, workspace: '/in-vm/repos/bookshop' })).toEqual([]);
});

it('streams a chat only after its VM is made', async () => {
  const starting = { ...chat, starting: { message: 'Hi' } };

  expect(await openUnreadable(starting, 'pending')).toEqual([]);
});

it('streams a chat on this computer from the start', async () => {
  expect(await openUnreadable(chat)).not.toEqual([]);
});

it('streams a chat in a pane only while its tab is in front', async () => {
  const [chatTab, otherTab] = splitTabs('chat', 'other');
  const live = new Set<string>();

  await renderWebComponent(
    <PaneContext value={{ id: 'chat', current: false, tiled: true }}>
      <Chat />
    </PaneContext>,
    {
      dashboard: { ...dashboard, tickets: [chat] },
      handleRequest: async (request) => {
        const { pathname } = new URL(request.url);

        if (pathname.endsWith('/events')) {
          live.add(pathname);
          request.signal.addEventListener('abort', () => live.delete(pathname));

          return new Response(new ReadableStream(), {
            headers: { 'content-type': 'text/event-stream' },
          });
        }

        return Response.json({ error: 'It is stopped.', code: 'unavailable' }, { status: 503 });
      },
    },
  );
  await waitFor(() => expect(live.size).toBe(1));

  act(otherTab.show);
  await waitFor(() => expect(live.size).toBe(0));

  act(chatTab.show);
  await waitFor(() => expect(live.size).toBe(1));
});
