import { DASHBOARD_KEY } from '@/web/data/query-keys';
import { PreferencesProvider } from '@/web/preferences/PreferencesProvider';
import '@/web/assets/styles/styles.css';
import '@visor/ui/assets/styles/tokens.css';
import '@visor/ui/assets/styles/typography.css';
import '@visor/ui/assets/styles/components.css';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  type AnyRootRoute,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import { Toasts } from '@visor/ui/Toasts';
import { createRoot } from 'react-dom/client';

import { DashboardSearchSchema } from '@/web/router/search';
import { sidebarRouteDashboard } from '@/web/shell/sidebar-routes-data.fixture';

import { PullPage } from './PullPage';
import { pullsOptions, searchPullsOptions, ticketPullsOptions } from './queries';

/** The pull request page's route, under the workspace route its page reads its params from. */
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

/** A client that reads only when told to, holding the lists a pull change refreshes. */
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

const container = document.getElementById('root');

if (container) {
  const viewport = document.createElement('meta');

  viewport.name = 'viewport';
  viewport.content = 'width=device-width, initial-scale=1';
  document.head.append(viewport);

  const client = pullReadyClient();

  Object.assign(window, { readyClient: client });

  const root = createRootRoute();

  const router = createRouter({
    routeTree: root.addChildren(pullReadyRoutes(root)),
    history: createMemoryHistory({ initialEntries: [PULL_READY_PATH] }),
  });

  createRoot(container).render(
    <PreferencesProvider>
      <QueryClientProvider client={client}>
        <RouterProvider router={router} />
        <Toasts />
      </QueryClientProvider>
    </PreferencesProvider>,
  );
}
