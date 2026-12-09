/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { screen, waitFor } from '@testing-library/react';
import type { ArchiveRequest } from '@visor/shared/chats/archive';
import type { Ticket } from '@visor/shared/chats/ticket';
import type { Dashboard } from '@visor/shared/home/dashboard';
import { dashboard, generalTicket } from '@visor/shared/home/dashboard.fixture';
import { testQueryClient } from '@visor/testing/render.fixture';

import { DASHBOARD_KEY } from '~/web/data/query-keys';
import { renderWebComponent } from '~/web/testing/render.fixture';

import { useArchiveConversations } from './archive';

const chat = (key: string, browsing: boolean): Ticket => ({
  ...generalTicket,
  kind: 'chat',
  key,
  conversationId: `conversation-${key}`,
  ...(browsing && {
    browser: {
      id: `browser-${key}`,
      url: 'https://example.test/',
      tabs: [{ id: `browser-${key}`, url: 'https://example.test/', title: '' }],
      active: `browser-${key}`,
    },
  }),
});

const BROWSING = 'chat-11111111-1111-4111-8111-111111111111';
const ALSO_BROWSING = 'chat-22222222-2222-4222-8222-222222222222';
const PLAIN = 'chat-33333333-3333-4333-8333-333333333333';

const Archiver = () => {
  const { mutate } = useArchiveConversations();

  return (
    <>
      <button type="button" onClick={() => mutate([{ key: BROWSING, archived: true }])}>
        Archive one
      </button>
      <button
        type="button"
        onClick={() =>
          mutate([
            { key: ALSO_BROWSING, archived: true },
            { key: PLAIN, archived: true },
          ])
        }
      >
        Archive two
      </button>
    </>
  );
};

const rows = (client: ReturnType<typeof testQueryClient>) =>
  client.getQueryData<Dashboard>(DASHBOARD_KEY)?.chats ?? [];

// Archived here, a chat with its browser open keeps its row, as the backend keeps it, so its tabs
// keep their pages rather than being freed and started again.
it('keeps a chat with a browser open on the dashboard when archived, alone or with others', async () => {
  const queryClient = testQueryClient();

  const { user } = await renderWebComponent(<Archiver />, {
    queryClient,
    dashboard: {
      ...dashboard,
      chats: [chat(BROWSING, true), chat(ALSO_BROWSING, true), chat(PLAIN, false)],
    },
    handleRequest: async (request) => {
      if (new URL(request.url).pathname !== '/api/conversations/archive') return;

      const body = (await request.json()) as ArchiveRequest;

      return Response.json({ ...body, archivedAt: '2026-11-01T09:00:00.000Z' });
    },
  });

  await user.click(screen.getByRole('button', { name: 'Archive one' }));
  await waitFor(() =>
    expect(rows(queryClient).find((row) => row.key === BROWSING)?.archivedAt).toBeDefined(),
  );

  await user.click(screen.getByRole('button', { name: 'Archive two' }));
  await waitFor(() => expect(rows(queryClient).some((row) => row.key === PLAIN)).toBe(false));

  expect(
    rows(queryClient).map(({ key, archivedAt, browser }) => ({ key, archivedAt, browser })),
  ).toEqual([
    { key: BROWSING, archivedAt: expect.any(String), browser: expect.anything() },
    { key: ALSO_BROWSING, archivedAt: expect.any(String), browser: expect.anything() },
  ]);
  expect(queryClient.getQueryData<Dashboard>(DASHBOARD_KEY)?.archivedCount).toBe(3);
});
