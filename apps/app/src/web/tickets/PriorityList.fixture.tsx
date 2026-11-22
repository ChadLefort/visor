import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import type { LinkedItem } from '@visor/shared/link';
import { priorityItems, type RemoteItem, remoteItems } from '@visor/shared/priority';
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

import { itemNeed } from './needs-you';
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
const STUDIO = { url: 'https://studio.example.test', name: 'Studio' };

/**
 * With `runs`: Studio's orchestrator, a chat that took on stages, still working, with one run on Studio
 * and one here, which waits on the owner, as Studio sends it.
 */
const ORCHESTRATOR_KEY = 'chat-f8ff6bcc-1d2e-4f3a-9b8c-0123456789ab';

const orchestrator: LinkedItem = {
  key: ORCHESTRATOR_KEY,
  summary: 'Split this into two conversations',
  status: 'running',
  updatedAt: generalTicket.updatedAt,
  runs: [
    {
      key: 'chat-split-studio',
      title: 'Note from Studio',
      state: 'working',
      instance: { ...STUDIO, key: 'chat-on-studio', path: '/chat/chat-on-studio' },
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

/** With `runs` too: a Jira ticket on Studio that waits on the owner there, its one run folded away. */
const studioTicket: LinkedItem = {
  key: 'TEST-1042',
  summary: 'Approve the payments provider migration plan',
  status: 'approval',
  updatedAt: generalTicket.updatedAt,
  runs: [{ key: 'run-ledger', title: 'Port the ledger', state: 'working', instance: STUDIO }],
};

const runHere: Ticket = {
  ...chat,
  key: 'chat-on-mac',
  summary: 'Note from this Mac',
  status: 'waiting',
  question: 'Which note?',
  runOf: {
    key: ORCHESTRATOR_KEY,
    summary: 'Split this into two conversations',
    instance: { ...STUDIO, path: `/chat/${ORCHESTRATOR_KEY}` },
    state: 'waiting',
  },
};

const STUDIO_RUN = { ...STUDIO, key: 'chat-note-studio', path: '/chat/chat-note-studio' };

/** With `local`: a local task here with two runs on Studio, one of them waiting on the owner. */
const localTask: Ticket = {
  ...generalTicket,
  summary: 'Check the staging deploy',
  status: 'running',
  runs: [
    { key: 'run-log', title: 'Read the deploy log', state: 'handed-back', instance: STUDIO_RUN },
    { key: 'run-studio', title: 'Note from Studio', state: 'waiting', instance: STUDIO_RUN },
  ],
  runsWaiting: [
    { key: 'run-studio', summary: 'Note from Studio', kind: 'question', instance: STUDIO },
  ],
};

const MEMBERS = [HERE, STUDIO, GLADOS];
const withRuns = search.has('runs');
const withLocal = search.has('local');

const remote = priorityItems({
  tickets: withRuns
    ? [...linked, ...remoteItems([{ instance: STUDIO, items: [orchestrator, studioTicket] }])]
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
            needs={[...(withLocal ? [localTask, ...waiting] : waiting), ...remote.waiting].map(
              itemNeed,
            )}
            working={remote.working.map(itemNeed)}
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
