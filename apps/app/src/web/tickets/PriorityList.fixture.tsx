import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import type { Ticket } from '@visor/shared/types';
import { useState } from 'react';
import { createRoot } from 'react-dom/client';

import { DASHBOARD_KEY } from '@/web/data/query-keys';
import { dashboard, generalTicket } from '@/web/local-tasks/test-fixtures';
import { PreferencesProvider } from '@/web/preferences/PreferencesProvider';
import { DashboardSearchSchema } from '@/web/router/search';
import '@/web/assets/styles/styles.css';
import '@visor/ui/assets/styles/typography.css';
import '@visor/ui/assets/styles/tokens.css';
import '@visor/ui/assets/styles/components.css';
import '@/web/shell/assets/sidebar.css';

import { priorityItems } from './filters';
import type { RemoteItem } from './linked-items';
import { NeedsYouList, WorkingList } from './PriorityList';

const GLADOS = { url: 'https://glados.example.test', name: 'GLaDOS' };

const chat: Ticket = { ...generalTicket, kind: 'chat', status: 'completed' };

/** What needs the owner: a chat waiting on GLaDOS, one GLaDOS asked for, and a Jira ticket. */
const waiting: Ticket[] = [
  {
    ...chat,
    key: 'chat-audit',
    summary: 'Audit the staging migrations',
    remoteWaiting: {
      instance: GLADOS,
      chat: { key: 'chat-remote', summary: 'Run the audit' },
      kind: 'question',
    },
  },
  {
    ...chat,
    key: 'chat-notes',
    summary: 'Draft release notes',
    question: 'Which week?',
    linkedFrom: {
      instance: GLADOS,
      chat: {
        key: 'chat-release',
        summary: 'release notes for the week',
        path: '/chat/chat-release',
      },
    },
  },
  {
    ...generalTicket,
    key: 'TEST-428',
    source: 'jira',
    kind: 'coding',
    summary: 'Fix the login redirect',
    status: 'approval',
  },
];

/** GLaDOS's own chat, waiting on the owner there. */
const linked: RemoteItem[] = [
  {
    key: 'chat-cart',
    kind: 'chat',
    summary: 'Show saved carts',
    status: 'waiting',
    question: 'Which page?',
    updatedAt: generalTicket.updatedAt,
    instance: GLADOS,
  },
];

const remote = priorityItems({ tickets: linked });
const search = new URLSearchParams(location.search);

// The sidebar's list beside its rail, at the width and density the address asks for, and which row
// opened here.
const Fixture = () => {
  const [selected, setSelected] = useState('');

  return (
    <main>
      <aside
        className="sidebar"
        data-cards={search.get('cards') ?? 'compact'}
        style={{ width: Number(search.get('width') ?? 280), height: 'auto' }}
      >
        <div style={{ width: 60, flexShrink: 0 }} />
        <div className="sidebar-content">
          <NeedsYouList
            items={waiting}
            remote={remote.waiting}
            selected={selected}
            onSelect={setSelected}
          />
          <WorkingList
            items={[]}
            remote={remote.working}
            selected={selected}
            onSelect={setSelected}
          />
        </div>
      </aside>
      <output aria-label="Opened">{selected || 'nothing'}</output>
    </main>
  );
};

const root = document.getElementById('root');

if (root) {
  const client = new QueryClient({ defaultOptions: { queries: { enabled: false, retry: false } } });

  client.setQueryData(DASHBOARD_KEY, dashboard);

  const router = createRouter({
    routeTree: createRootRoute({ validateSearch: DashboardSearchSchema, component: Fixture }),
    history: createMemoryHistory({ initialEntries: ['/'] }),
  });

  createRoot(root).render(
    <PreferencesProvider>
      <QueryClientProvider client={client}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </PreferencesProvider>,
  );
}
