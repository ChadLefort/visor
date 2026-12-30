import { QueryClient } from '@tanstack/react-query';
import { createRootRoute, createRoute, Outlet, useRouterState } from '@tanstack/react-router';
import type { AnyRootRoute } from '@tanstack/react-router';
import type { CliCapability } from '@visor/shared/cli/cli-capabilities';
import { dashboard } from '@visor/shared/home/dashboard.fixture';

import { DASHBOARD_KEY } from '~/web/data/query-keys';
import { DashboardSearchSchema } from '~/web/router/search';
import { openPage } from '~/web/testing/page.fixture';

import { GithubSearchSchema } from './filters';
import { GithubView } from './GithubView';
import { everyPullOptions, pullsOptions } from './queries';

export const pullHistoryClient = (cli: CliCapability[] = []) => {
  const client = new QueryClient({
    defaultOptions: { queries: { enabled: false, retry: false, refetchOnWindowFocus: false } },
  });

  client.setQueryDefaults(pullsOptions.queryKey, { enabled: true });
  client.setQueryDefaults(everyPullOptions('open').queryKey, { enabled: true });
  client.setQueryData(DASHBOARD_KEY, dashboard);
  client.setQueryData(['tools'], { gh: true, cli, sandbox: false });

  return client;
};

export const PullHistoryFixture = () => {
  const search = useRouterState({ select: (state) => state.location.search });

  return (
    <>
      <Outlet />
      <output data-route>{JSON.stringify(search)}</output>
    </>
  );
};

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

if (document.getElementById('root')) {
  const viewport = document.createElement('meta');

  viewport.name = 'viewport';
  viewport.content = 'width=device-width, initial-scale=1';
  document.head.append(viewport);

  const root = createRootRoute({ component: PullHistoryFixture });

  await openPage(root.addChildren(pullHistoryRoutes(root)), {
    route: new URLSearchParams(location.search).get('route') ?? '/github/?tab=all',
    client: pullHistoryClient(),
  });
}
