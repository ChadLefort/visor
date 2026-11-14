import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import type { Dashboard } from '@visor/shared/dashboard';
import { createRoot } from 'react-dom/client';

import { DASHBOARD_KEY } from '@/web/data/query-keys';
import { ticketPullsOptions } from '@/web/github/queries';
import { generalTicket } from '@/web/local-tasks/test-fixtures';
import { PreferencesProvider } from '@/web/preferences/PreferencesProvider';
import { DashboardSearchSchema } from '@/web/router/search';
import { settingsOptions } from '@/web/settings/data';
import { sidebarRouteDashboard } from '@/web/shell/sidebar-routes-data.fixture';
import '@/web/assets/styles/styles.css';
import '@visor/ui/assets/styles/tokens.css';
import '@visor/ui/assets/styles/typography.css';
import '@visor/ui/assets/styles/components.css';

import { IssuePage } from './IssuePage';

/** The demo's issue the page opens: one line of description and a comment. */
export const ISSUE_KEY = 'TEST-436';

const container = document.getElementById('root');

if (container) {
  const viewport = document.createElement('meta');

  viewport.name = 'viewport';
  viewport.content = 'width=device-width, initial-scale=1';
  document.head.append(viewport);

  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false, staleTime: Infinity } },
  });

  // The dashboard, with the issue's run in Development as the demo has it, and the issue's pull
  // requests are read already; the issue is the page's read.
  client.setQueryData(DASHBOARD_KEY, {
    ...sidebarRouteDashboard,
    tickets: [
      ...sidebarRouteDashboard.tickets,
      {
        ...generalTicket,
        key: ISSUE_KEY,
        source: 'jira',
        kind: 'coding',
        summary: 'Make the chamber board readable on phones',
      },
    ],
  } satisfies Dashboard);
  client.setQueryData(ticketPullsOptions(ISSUE_KEY).queryKey, []);
  await client.fetchQuery(settingsOptions);

  const root = createRootRoute();

  const workspace = createRoute({
    getParentRoute: () => root,
    id: '_workspace',
    validateSearch: DashboardSearchSchema,
  });

  const router = createRouter({
    routeTree: root.addChildren([
      workspace.addChildren([
        createRoute({
          getParentRoute: () => workspace,
          path: '/jira/$key',
          component: IssuePage,
        }),
      ]),
    ]),
    history: createMemoryHistory({ initialEntries: [`/jira/${ISSUE_KEY}`] }),
  });

  createRoot(container).render(
    <PreferencesProvider>
      <QueryClientProvider client={client}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </PreferencesProvider>,
  );
}
