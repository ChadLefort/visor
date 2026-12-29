import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import type { ConversationSnapshot } from '@visor/shared/chats/conversation';
import { dashboard } from '@visor/shared/home/dashboard.fixture';
import { ContextMenuProvider } from '@visor/ui/context-menu/ContextMenu';
import { createRoot } from 'react-dom/client';

import { activitySnapshot } from '~/web/conversation/activity-data.fixture';
import { Conversation } from '~/web/conversation/Conversation';
import { DASHBOARD_KEY, SESSION_KEY, snapshotKey } from '~/web/data/query-keys';
import { setVimMode } from '~/web/keys/vim-mode.fixture';
import { PreferencesProvider } from '~/web/preferences/PreferencesProvider';
import { DashboardSearchSchema } from '~/web/router/search';

import '~/web/assets/styles/styles.css';
import '@visor/ui/assets/styles/typography.css';
import '@visor/ui/assets/styles/tokens.css';
import '@visor/ui/assets/styles/components.css';

import { SideChat } from './SideChat';

const client = new QueryClient({ defaultOptions: { queries: { enabled: false, retry: false } } });
const base = activitySnapshot('waiting', '');

const parent: ConversationSnapshot = {
  ...base,
  ticket: {
    ...base.ticket,
    key: 'chat-parent',
    kind: 'chat',
    summary: 'Fix the flaky deploy',
    status: 'running',
    repository: '/project-a',
  },
  messages: [
    { id: 'ask', role: 'user', text: 'The deploy keeps failing on Tower.' },
    { id: 'stage', role: 'user', source: 'workflow', text: 'Stage instructions.' },
    { id: 'answer', role: 'assistant', text: 'It retries the upload three times, then gives up.' },
  ],
  responseActivity: { id: 'turn', since: '' },
};

const side: ConversationSnapshot = {
  ...base,
  ticket: { ...base.ticket, key: 'chat-side', kind: 'chat', summary: 'why three retries?' },
  messages: [
    { id: 'question', role: 'user', text: 'why three retries?' },
    { id: 'reply', role: 'assistant', text: 'The upload helper caps them at three.' },
  ],
};

client.setQueryData(SESSION_KEY, { authenticated: true, owner: { id: 'owner' } });
client.setQueryData(DASHBOARD_KEY, dashboard);
client.setQueryData(snapshotKey(parent.ticket.key), parent);

const requests: { method: string; path: string; body?: unknown }[] = [];

window.fetch = Object.assign(
  async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const { pathname } = new URL(url, location.href);
    const method = init?.method ?? 'GET';

    requests.push({
      method,
      path: pathname,
      body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
    });

    if (method === 'POST' && pathname === '/api/chats') {
      return Response.json(side.ticket, { status: 201 });
    }

    if (pathname === `/api/tickets/${side.ticket.key}`) return Response.json(side);

    return Response.json({ error: 'No live services in this fixture' }, { status: 404 });
  },
  { preconnect: fetch.preconnect },
);

class QuietSource extends EventTarget {
  readyState = 1;
  close() {}
}

Object.assign(window, { EventSource: QuietSource, sideChatRequests: requests });
setVimMode(false);

const Fixture = () => (
  <>
    <Conversation snapshot={parent} controls={null} />
    <SideChat />
  </>
);

const route = createRootRoute({ validateSearch: DashboardSearchSchema, component: Fixture });

const router = createRouter({
  routeTree: route,
  history: createMemoryHistory({ initialEntries: ['/'] }),
});

const root = document.getElementById('root');

if (root) {
  createRoot(root).render(
    <PreferencesProvider>
      <QueryClientProvider client={client}>
        <ContextMenuProvider>
          <RouterProvider router={router} />
        </ContextMenuProvider>
      </QueryClientProvider>
    </PreferencesProvider>,
  );
}
