import { QueryClient } from '@tanstack/react-query';
import { createRootRoute, createRoute, Outlet } from '@tanstack/react-router';
import type { AnyRootRoute } from '@tanstack/react-router';
import { Toasts } from '@visor/ui/toasts/Toasts';

import { DASHBOARD_KEY } from '~/web/data/query-keys';
import { DashboardSearchSchema } from '~/web/router/search';
import { sidebarRouteDashboard } from '~/web/shell/sidebar-routes-data.fixture';
import { openPage } from '~/web/testing/page.fixture';

import { PullPage } from './PullPage';
import { pullsOptions, searchPullsOptions, ticketPullsOptions } from './queries';

export const pullReadyRoutes = (root: AnyRootRoute) => {
  const workspace = createRoute({
    getParentRoute: () => root,
    id: '_workspace',
    validateSearch: DashboardSearchSchema,
  });

  return [
    workspace.addChildren([
      createRoute({
        getParentRoute: () => workspace,
        path: '/github/$owner/$repo/pull/$number',
        component: PullPage,
      }),
    ]),
  ];
};

export const PULL_READY_PATH = '/github/fixture/ready/pull/1';

export const pullReadyClient = () => {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false, refetchOnWindowFocus: false, staleTime: Infinity },
      mutations: { retry: false },
    },
  });

  client.setQueryData(DASHBOARD_KEY, sidebarRouteDashboard);
  client.setQueryData(pullsOptions.queryKey, { login: 'fixture', authored: [], reviewing: [] });
  client.setQueryData(searchPullsOptions('draft').queryKey, []);
  client.setQueryData(ticketPullsOptions('FIX-1').queryKey, []);

  return client;
};

if (document.getElementById('root')) {
  const viewport = document.createElement('meta');

  viewport.name = 'viewport';
  viewport.content = 'width=device-width, initial-scale=1';
  document.head.append(viewport);

  const client = pullReadyClient();

  Object.assign(window, { readyClient: client });

  const root = createRootRoute({
    component: () => (
      <>
        <Outlet />
        <Toasts />
      </>
    ),
  });

  await openPage(root.addChildren(pullReadyRoutes(root)), { route: PULL_READY_PATH, client });
}
