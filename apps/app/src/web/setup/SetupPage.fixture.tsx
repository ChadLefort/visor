import { PreferencesProvider } from '~/web/preferences/PreferencesProvider';
import '~/web/assets/styles/styles.css';
import '@visor/ui/assets/styles/typography.css';
import '@visor/ui/assets/styles/tokens.css';
import '@visor/ui/assets/styles/components.css';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import type { Dashboard } from '@visor/shared/dashboard';
import { createRoot } from 'react-dom/client';

import { DASHBOARD_KEY, SESSION_KEY } from '~/web/data/query-keys';
import { dashboard } from '~/web/local-tasks/test-fixtures';

import { SetupPage } from './SetupPage';

const element = document.getElementById('root');

if (element) {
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

  // A project deep in a long path, with worktrees in a folder of its own.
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

  const router = createRouter({
    context: { queryClient: client },
    routeTree: root,
    history: createMemoryHistory({ initialEntries: ['/'] }),
  });

  createRoot(element).render(
    <PreferencesProvider>
      <QueryClientProvider client={client}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </PreferencesProvider>,
  );
}
