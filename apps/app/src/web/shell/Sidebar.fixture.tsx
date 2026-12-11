import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from '@tanstack/react-router';
import { createRoot } from 'react-dom/client';

import { DASHBOARD_KEY } from '~/web/data/query-keys';
import { PreferencesProvider } from '~/web/preferences/PreferencesProvider';

import '~/web/assets/styles/styles.css';
import '@visor/ui/assets/styles/typography.css';
import '@visor/ui/assets/styles/tokens.css';
import '@visor/ui/assets/styles/components.css';
import { dashboard, generalTicket, withSections } from '@visor/shared/home/dashboard.fixture';

import { boardIssuesOptions, JIRA_ASSIGNED_KEY } from '~/web/jira/queries';
import { seedAgentNeeds } from '~/web/tickets/needs-seed.fixture';

import { Sidebar } from './Sidebar';

const data = withSections({
  ...dashboard,
  appearance: {
    theme: 'one-dark',
    custom: [],
    sidebarDensity:
      new URLSearchParams(location.search).get('density') === 'compact'
        ? ('compact' as const)
        : ('comfortable' as const),
  },
  jira: {
    ...dashboard.jira,
    panel: true,
    candidates: [{ key: 'PROJ-5011', summary: 'Assigned fixture' }],
  },
  tickets: [
    {
      ...generalTicket,
      key: 'local-running',
      summary: 'Working fixture',
      status: 'running' as const,
    },
    {
      ...generalTicket,
      key: 'local-idle',
      summary: 'Idle ticket fixture',
      status: 'stopped' as const,
      stage: 'research' as const,
    },
    {
      ...generalTicket,
      key: 'TEST-412',
      source: 'jira' as const,
      kind: 'coding' as const,
      summary: 'Long key fixture',
      status: 'stopped' as const,
    },
  ],
  chats: [
    {
      ...generalTicket,
      kind: 'chat' as const,
      key: 'chat-idle',
      summary: 'Recent fixture',
      status: 'waiting' as const,
    },
  ],
});

const client = new QueryClient({
  defaultOptions: { queries: { retry: false, staleTime: Infinity } },
});

client.setQueryData(DASHBOARD_KEY, data);
client.setQueryData(JIRA_ASSIGNED_KEY, data.jira.candidates);
seedAgentNeeds(client, data);
client.setQueryData(
  [...boardIssuesOptions().queryKey],
  [
    { key: 'PROJ-1', summary: 'Review sidebar fixture', status: 'In Review', mine: true },
    { key: 'PROJ-2', summary: 'Develop sidebar fixture', status: 'In Progress', mine: true },
    { key: 'PROJ-3', summary: 'Other owner fixture', status: 'In Progress', mine: false },
  ],
);

const root = createRootRoute({
  component: () => (
    <QueryClientProvider client={client}>
      <Sidebar dashboard={data} selected="" onSelect={() => {}} />
      <Outlet />
    </QueryClientProvider>
  ),
});

const index = createRoute({ getParentRoute: () => root, path: '/' });

const jira = createRoute({
  getParentRoute: () => root,
  path: '/jira/$key',
  component: () => <p id="jira-detail">Assigned Jira detail</p>,
});

const work = createRoute({ getParentRoute: () => root, path: '/work' });
const jiraBoard = createRoute({ getParentRoute: () => root, path: '/jira' });

const router = createRouter({
  routeTree: root.addChildren([index, jira, jiraBoard, work]),
  history: createMemoryHistory({ initialEntries: ['/'] }),
});

const container = document.getElementById('root');

if (container) {
  createRoot(container).render(
    <PreferencesProvider>
      <RouterProvider router={router} />
    </PreferencesProvider>,
  );
}
