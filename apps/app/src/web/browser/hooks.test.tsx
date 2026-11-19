/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { act, waitFor } from '@testing-library/react';
import type { Dashboard } from '@visor/shared/dashboard';
import type { Ticket } from '@visor/shared/types';
import { restoreAfterTest, testQueryClient } from '@visor/testing/render.fixture';

import { useDashboard } from '@/web/data/dashboard';
import { DASHBOARD_KEY } from '@/web/data/query-keys';
import { dashboard, generalTicket } from '@/web/local-tasks/test-fixtures';
import { renderWebComponent } from '@/web/testing/render.fixture';

import { useDesktopBrowserSync } from './hooks';
import { keepBrowserProfile } from './profiles';

// A chat in a folder outside any project, so its browser has a profile of its own.
const KEY = 'chat-11111111-1111-4111-8111-111111111111';
const PROFILE = `persist:visor-${KEY}`;

const chat: Ticket = {
  ...generalTicket,
  kind: 'chat',
  key: KEY,
  conversationId: 'conversation-folder',
  workspace: '/work/folder',
};

const Sync = () => {
  useDesktopBrowserSync(true, useDashboard().data);

  return null;
};

type Answer = 'exists' | 'gone' | 'never' | 'fails';

/**
 * The desktop sync, with the chat's own sign-ins on this device. The archived list never has it,
 * as when it's open now; only the board says whether it still exists.
 */
const renderSync = async (answer: Answer) => {
  const cleared: string[] = [];
  const asked: string[][] = [];
  const queryClient = testQueryClient();

  restoreAfterTest(() => Reflect.deleteProperty(window, 'visorDesktop'));
  Object.assign(window, { visorDesktop: { clearBrowser: (name: string) => cleared.push(name) } });
  keepBrowserProfile(KEY, PROFILE);

  await renderWebComponent(<Sync />, {
    queryClient,
    dashboard: { ...dashboard, chats: [chat] },
    handleRequest: async (request) => {
      const url = new URL(request.url);

      if (url.pathname === '/api/conversations/archived')
        return Response.json({ items: [], total: 0 });

      if (url.pathname !== '/api/conversations/exist') return;

      asked.push(url.searchParams.getAll('keys'));

      if (answer === 'never') return new Promise<Response>(() => {});

      if (answer === 'fails') return Response.json({ error: 'Away.' }, { status: 503 });

      return Response.json({ keys: answer === 'exists' ? [KEY] : [] });
    },
  });

  return { cleared, asked, queryClient };
};

// The answer has come and the sync has run with it.
const settled = async (queryClient: ReturnType<typeof testQueryClient>) => {
  await waitFor(() =>
    expect(
      queryClient.getQueriesData({ queryKey: ['conversations', 'exist'] }).some(([, data]) => data),
    ).toBe(true),
  );
  await act(async () => {});
};

it("keeps the sign-ins of a chat a stale dashboard doesn't list, while the board still has it", async () => {
  const { cleared, asked, queryClient } = await renderSync('exists');

  // As on waking: the dashboard from before the Mac slept, archived then, brought back since.
  act(() => {
    queryClient.setQueryData<Dashboard>(DASHBOARD_KEY, (stale) => stale && { ...stale, chats: [] });
  });
  await act(() => queryClient.refetchQueries({ queryKey: ['conversations', 'exist'] }));
  await settled(queryClient);
  expect(new Set(asked.flat())).toEqual(new Set([KEY]));
  expect(cleared).not.toContain(PROFILE);
});

it('clears the sign-ins of a chat the board no longer has', async () => {
  const { cleared } = await renderSync('gone');

  await waitFor(() => expect(cleared).toContain(PROFILE));
});

it('clears nothing while the board has not answered, or when asking fails', async () => {
  for (const answer of ['never', 'fails'] as const) {
    const { cleared, asked, queryClient } = await renderSync(answer);

    await waitFor(() => expect(asked.length).toBeGreaterThan(0));

    // The failure has landed, so the sync has had its chance to act on it.
    if (answer === 'fails')
      await waitFor(() =>
        expect(
          queryClient
            .getQueryCache()
            .findAll({ queryKey: ['conversations', 'exist'] })
            .some((query) => query.state.status === 'error'),
        ).toBe(true),
      );

    await act(async () => {});
    expect(cleared).not.toContain(PROFILE);
  }
});
