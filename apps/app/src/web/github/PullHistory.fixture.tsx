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
  Outlet,
  RouterProvider,
  useRouterState,
} from '@tanstack/react-router';
import type { CliCapability } from '@visor/shared/cli-capabilities';
import { createRoot } from 'react-dom/client';

import { dashboard } from '@/web/local-tasks/test-fixtures';
import { DashboardSearchSchema } from '@/web/router/search';

import { GithubSearchSchema } from './filters';
import { GithubView } from './GithubView';
import { pullsOptions } from './queries';

/** The page's client: only the pull request lists read, with no tools beyond what `cli` offers. */
export const pullHistoryClient = (cli: CliCapability[] = []) => {
  const client = new QueryClient({
    defaultOptions: { queries: { enabled: false, retry: false, refetchOnWindowFocus: false } },
  });

  client.setQueryDefaults(pullsOptions.queryKey, { enabled: true });
  client.setQueryData(DASHBOARD_KEY, dashboard);
  client.setQueryData(['tools'], { gh: true, cli, sandbox: false });

  return client;
};

/** The page beside its search, as JSON. */
export const PullHistoryFixture = () => {
  const search = useRouterState({ select: (state) => state.location.search });

  return (
    <>
      <Outlet />
      <output data-route>{JSON.stringify(search)}</output>
    </>
  );
};

/** The GitHub page, under the app's workspace route. */
export const pullHistoryRoutes = (root: AnyRootRoute) => {
  const workspace = createRoute({
    getParentRoute: () => root,
    id: '_workspace',
    validateSearch: DashboardSearchSchema,
  });

  return [
    workspace.addChildren([
      createRoute({
        getParentRoute: () => workspace,
        path: '/github/',
        validateSearch: GithubSearchSchema,
        component: GithubView,
      }),
    ]),
  ];
};

const container = document.getElementById('root');

if (container) {
  const viewport = document.createElement('meta');

  viewport.name = 'viewport';
  viewport.content = 'width=device-width, initial-scale=1';
  document.head.append(viewport);

  const root = createRootRoute({ component: PullHistoryFixture });

  const router = createRouter({
    routeTree: root.addChildren(pullHistoryRoutes(root)),
    history: createMemoryHistory({
      initialEntries: [new URLSearchParams(location.search).get('route') ?? '/github/?tab=all'],
    }),
  });

  await router.load();
  createRoot(container).render(
    <PreferencesProvider>
      <QueryClientProvider client={pullHistoryClient()}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </PreferencesProvider>,
  );
}
