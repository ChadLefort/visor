import { QueryClient } from '@tanstack/react-query';
import { createRootRoute, createRoute } from '@tanstack/react-router';
import type { Dashboard } from '@visor/shared/home/dashboard';
import { generalTicket } from '@visor/shared/home/dashboard.fixture';

import { DASHBOARD_KEY } from '~/web/data/query-keys';
import { ticketPullsOptions } from '~/web/github/queries';
import { DashboardSearchSchema } from '~/web/router/search';
import { settingsOptions } from '~/web/settings/data';
import { sidebarRouteDashboard } from '~/web/shell/sidebar-routes-data.fixture';
import { openPage } from '~/web/testing/page.fixture';

import { IssuePage } from './IssuePage';

const ISSUE_KEY = 'TEST-436';

const viewport = document.createElement('meta');

viewport.name = 'viewport';
viewport.content = 'width=device-width, initial-scale=1';
document.head.append(viewport);

const client = new QueryClient({
  defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false, staleTime: Infinity } },
});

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
await client.query(settingsOptions);

const root = createRootRoute();

const workspace = createRoute({
  getParentRoute: () => root,
  id: '_workspace',
  validateSearch: DashboardSearchSchema,
});

await openPage(
  root.addChildren([
    workspace.addChildren([
      createRoute({
        getParentRoute: () => workspace,
        path: '/jira/$key',
        component: IssuePage,
      }),
    ]),
  ]),
  { route: `/jira/${ISSUE_KEY}`, client },
);
