import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import type { ConversationSnapshot } from '@visor/shared/chats/conversation';
import type { Ticket } from '@visor/shared/chats/ticket';
import { dashboard } from '@visor/shared/home/dashboard.fixture';
import { ContextMenuProvider } from '@visor/ui/context-menu/ContextMenu';
import { createRoot } from 'react-dom/client';

import { activitySnapshot } from '~/web/conversation/activity-data.fixture';
import { DASHBOARD_KEY, SESSION_KEY } from '~/web/data/query-keys';
import { setVimMode } from '~/web/keys/vim-mode.fixture';
import { PreferencesProvider } from '~/web/preferences/PreferencesProvider';
import { DashboardSearchSchema } from '~/web/router/search';
import { SideChat } from '~/web/side-chats/SideChat';
import { LeaderKeys } from '~/web/vim/LeaderKeys';

import '~/web/assets/styles/styles.css';
import '@visor/ui/assets/styles/typography.css';
import '@visor/ui/assets/styles/tokens.css';
import '@visor/ui/assets/styles/components.css';
import '@visor/editor/testing/browser/assets/code.css';

import { startChatWith } from './ask-agent';
import { SideChats } from './SideChats';

const DIRECTORY = '/project-a';
const base = activitySnapshot('waiting', '');

const chat = (key: string, summary: string, updatedAt: string, extra: Partial<Ticket> = {}) => ({
  ...base.ticket,
  key,
  summary,
  kind: 'chat' as const,
  status: 'completed' as const,
  repository: DIRECTORY,
  updatedAt,
  ...extra,
});

const started = chat('chat-why', 'why so slow?', '2026-11-08T10:00:00.000Z');

const snapshot = (ticket: Ticket): ConversationSnapshot => ({
  ...base,
  ticket,
  messages: [
    { id: 'question', role: 'user', text: ticket.summary },
    { id: 'reply', role: 'assistant', text: `Answering ${ticket.summary}` },
  ],
});

export class QuietSource extends EventTarget {
  readyState = 1;
  close() {}
}

export const sideChatsBackend = () => {
  const client = new QueryClient({
    defaultOptions: { queries: { enabled: false, retry: false }, mutations: { retry: false } },
  });

  const chats = () => client.getQueryData<{ chats: Ticket[] }>(DASHBOARD_KEY)?.chats ?? [];

  const setChats = (next: Ticket[]) =>
    client.setQueryData(DASHBOARD_KEY, { ...dashboard, chats: next });

  client.setQueryData(SESSION_KEY, { authenticated: true, owner: { id: 'owner' } });
  setChats([
    chat('chat-elsewhere', 'In another directory', '2026-11-08T09:00:00.000Z', {
      repository: '/project-b',
    }),
    chat('chat-archived', 'Put away', '2026-11-08T09:00:00.000Z', {
      archivedAt: '2026-11-08T09:30:00.000Z',
    }),
  ]);

  const handleRequest = (request: Request) => {
    const { pathname } = new URL(request.url);

    if (request.method === 'POST' && pathname === '/api/chats') {
      setChats([...chats(), started]);

      return Response.json(started, { status: 201 });
    }

    const ticket = chats().find(({ key }) => pathname === `/api/tickets/${key}`);

    if (ticket) return Response.json(snapshot(ticket));

    return Response.json({ error: 'No live services in this fixture' }, { status: 404 });
  };

  return {
    client,
    handleRequest,
    startFromCode: () => startChatWith(client, DIRECTORY, 'why so slow?'),
    addOlderChat: () =>
      setChats([...chats(), chat('chat-older', 'an older question', '2026-11-07T10:00:00.000Z')]),
  };
};

export const SideChatsFixture = () => (
  <>
    <div className="code-toolbar">
      <SideChats folder={DIRECTORY} />
    </div>
    <SideChat />
    <LeaderKeys />
  </>
);

const root = document.getElementById('root');

if (root) {
  const backend = sideChatsBackend();

  window.fetch = Object.assign(
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;

      return backend.handleRequest(new Request(new URL(url, location.href), init));
    },
    { preconnect: fetch.preconnect },
  );

  Object.assign(window, {
    EventSource: QuietSource,
    // Left running in the page: the test waits for the drawer rather than this promise, which
    // Chrome may collect before it settles.
    startFromCode: () => {
      void backend.startFromCode();
    },
    addOlderChat: backend.addOlderChat,
  });
  setVimMode(true);

  const router = createRouter({
    routeTree: createRootRoute({
      validateSearch: DashboardSearchSchema,
      component: SideChatsFixture,
    }),
    history: createMemoryHistory({ initialEntries: ['/'] }),
  });

  createRoot(root).render(
    <PreferencesProvider>
      <QueryClientProvider client={backend.client}>
        <ContextMenuProvider>
          <RouterProvider router={router} />
        </ContextMenuProvider>
      </QueryClientProvider>
    </PreferencesProvider>,
  );
}
