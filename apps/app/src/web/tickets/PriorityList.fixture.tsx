import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import type { LinkedItem } from '@visor/shared/link';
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
import { type RemoteItem, remoteItems } from './linked-items';
import { PriorityList } from './PriorityList';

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

const search = new URLSearchParams(location.search);
const HERE = { url: 'https://here.example.test', name: 'MacBook' };
const CAKE = { url: 'https://cake.example.test', name: 'Cake' };

/**
 * With `runs`: Cake's orchestrator, still working, with one run on Cake and one here, which waits
 * on the owner, as Cake sends it.
 */
const orchestrator: LinkedItem = {
  key: 'chat-split',
  kind: 'chat',
  summary: 'Split this into two conversations',
  status: 'running',
  updatedAt: generalTicket.updatedAt,
  runs: [
    {
      key: 'chat-split-cake',
      title: 'Note from Cake',
      state: 'working',
      instance: { ...CAKE, key: 'chat-on-cake', path: '/chat/chat-on-cake' },
    },
    // Named by a buggy instance with an address that isn't linked here.
    {
      key: 'chat-split-elsewhere',
      title: 'Note from nowhere',
      state: 'working',
      instance: { url: 'https://elsewhere.example.test', name: 'Elsewhere', key: 'chat-x' },
    },
    {
      key: 'chat-split-mac',
      title: 'Note from this Mac',
      state: 'waiting',
      waiting: 'question',
      instance: { ...HERE, key: 'chat-on-mac', path: '/chat/chat-on-mac' },
    },
  ],
};

/** With `runs` too: a Jira ticket on Cake that waits on the owner there, its one run folded away. */
const cakeTicket: LinkedItem = {
  key: 'TEST-1042',
  summary: 'Approve the payments provider migration plan',
  status: 'approval',
  updatedAt: generalTicket.updatedAt,
  runs: [{ key: 'run-ledger', title: 'Port the ledger', state: 'working', instance: CAKE }],
};

const runHere: Ticket = {
  ...chat,
  key: 'chat-on-mac',
  summary: 'Note from this Mac',
  status: 'waiting',
  question: 'Which note?',
  runOf: {
    key: 'chat-split',
    summary: 'Split this into two conversations',
    instance: { ...CAKE, path: '/chat/chat-split' },
    state: 'waiting',
  },
};

const MEMBERS = [HERE, CAKE, GLADOS];
const withRuns = search.has('runs');

const remote = priorityItems({
  tickets: withRuns
    ? [...linked, ...remoteItems([{ instance: CAKE, items: [orchestrator, cakeTicket] }])]
    : linked,
});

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
          <PriorityList
            items={{ waiting, working: [] }}
            remote={remote}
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

  client.setQueryData(DASHBOARD_KEY, withRuns ? { ...dashboard, chats: [runHere] } : dashboard);
  client.setQueryData(['link'], {
    linked: true,
    self: HERE.url,
    master: HERE.url,
    members: MEMBERS,
    sync: { todos: false, calendar: false },
  });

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
