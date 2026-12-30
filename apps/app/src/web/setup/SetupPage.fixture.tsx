import { QueryClient } from '@tanstack/react-query';
import { createRootRoute } from '@tanstack/react-router';
import type { Dashboard } from '@visor/shared/home/dashboard';
import { dashboard } from '@visor/shared/home/dashboard.fixture';

import { DASHBOARD_KEY, SESSION_KEY } from '~/web/data/query-keys';
import { openPage } from '~/web/testing/page.fixture';

import { SetupPage } from './SetupPage';

const viewport = document.createElement('meta');

viewport.name = 'viewport';
viewport.content = 'width=device-width, initial-scale=1';
document.head.append(viewport);

const client = new QueryClient({
  defaultOptions: { queries: { retry: false, refetchOnMount: false, staleTime: Infinity } },
});

client.setQueryData(SESSION_KEY, {
  authenticated: true,
  requiresAuth: false,
  owner: { id: 'fixture-owner-id', username: 'fixture-owner', name: 'Fixture Owner' },
});

client.setQueryData<Dashboard>(DASHBOARD_KEY, {
  ...dashboard,
  projects: [
    {
      path: '/private/var/folders/fixture/long/checkouts/team-repositories/test-chambers',
      name: 'test-chambers',
      worktreeFolder: '/private/var/folders/fixture/long/worktrees/team-repositories/chambers',
    },
  ],
});

const root = createRootRoute({ component: SetupPage });

await openPage(root, { client });
