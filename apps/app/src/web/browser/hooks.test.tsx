/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { act, waitFor } from '@testing-library/react';
import type { Dashboard } from '@visor/shared/dashboard';
import { dashboardEventsPath } from '@visor/shared/transport';
import type { Ticket } from '@visor/shared/types';
import { restoreAfterTest, testQueryClient } from '@visor/testing/render.fixture';

import { fakeDesktopBridge } from '@/desktop/bridge.fixture';
import { useDashboard } from '@/web/data/dashboard';
import { DASHBOARD_KEY } from '@/web/data/query-keys';
import { dashboard, generalTicket } from '@/web/local-tasks/test-fixtures';
import { renderWebComponent } from '@/web/testing/render.fixture';

import { useDesktopBrowser, useDesktopBrowserSync } from './hooks';
import { keepBrowserProfile } from './profiles';
import { desktopBrowserView } from './views';
import { defineFakeWebview } from './webview.fixture';

// The desktop window's tag, whose views' pages never load here.
defineFakeWebview();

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
  Object.assign(window, {
    visorDesktop: { clearBrowser: (name: string) => cleared.push(name), restartBackend: () => {} },
  });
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

// The pane and the dashboard's stream, as the workspace reads them.
const Stream = () => {
  const { desktop, paneHost } = useDesktopBrowser();

  const from = paneHost === undefined ? 'own' : { paneHost };

  return <output>{`${desktop} ${dashboardEventsPath(desktop ? from : undefined)}`}</output>;
};

it("names this computer on another instance's stream once the host says where it is, and not before", async () => {
  const lends = Promise.withResolvers<string | undefined>();

  await renderWebComponent(<Stream />, {
    desktop: fakeDesktopBridge({ paneHost: () => lends.promise }),
  });

  const shown = () => document.querySelector('output')?.textContent;

  expect(shown()).toBe('false /api/events');

  lends.resolve('https://mac.example.test:3443');
  await waitFor(() =>
    expect(shown()).toBe(
      'true /api/events?desktop=1&paneHost=https%3A%2F%2Fmac.example.test%3A3443',
    ),
  );
});

it("sends neither on another instance's stream when this computer doesn't lend its pane", async () => {
  await renderWebComponent(<Stream />, {
    desktop: fakeDesktopBridge({ paneHost: async () => undefined }),
  });

  await act(async () => {});
  expect(document.querySelector('output')?.textContent).toBe('false /api/events');
});

const PaneSync = () => {
  useDesktopBrowserSync(useDesktopBrowser().desktop, useDashboard().data);

  return null;
};

it("draws a pane on another instance's page, in the partition its board names, once this computer lends it", async () => {
  const partition = 'persist:visor-linked-0123456789abcdef-fedcba9876543210';
  const key = 'chat-22222222-2222-4222-8222-222222222222';
  const browser = { id: 'tab', url: 'https://example.test/', partition, host: { name: 'Mac' } };

  await renderWebComponent(<PaneSync />, {
    dashboard: { ...dashboard, chats: [{ ...chat, key, browser }] },
    desktop: fakeDesktopBridge({ paneHost: async () => 'https://mac.example.test' }),
  });

  await waitFor(() =>
    expect(desktopBrowserView(key, 'tab')?.getAttribute('partition')).toBe(partition),
  );
});
