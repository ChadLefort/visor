import { QueryClient } from '@tanstack/react-query';
import { createRootRoute, createRoute } from '@tanstack/react-router';

import { DashboardSearchSchema } from '~/web/router/search';
import { openPage } from '~/web/testing/page.fixture';

import { RunPage } from './RunPage';

const RUN_PATH = '/github/aperture/test-chambers/actions/runs/9001';

const viewport = document.createElement('meta');

viewport.name = 'viewport';
viewport.content = 'width=device-width, initial-scale=1';
document.head.append(viewport);

const client = new QueryClient({
  defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false, staleTime: Infinity } },
});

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
        path: '/github/$owner/$repo/actions/runs/$id',
        component: RunPage,
      }),
    ]),
  ]),
  { route: RUN_PATH, client },
);
