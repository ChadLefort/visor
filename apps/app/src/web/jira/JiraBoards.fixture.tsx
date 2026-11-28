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

import { setVimMode } from '~/web/keys/vim-preference';
import { PreferencesProvider } from '~/web/preferences/PreferencesProvider';
import { settingsOptions } from '~/web/settings/data';
import { useVimNavigation } from '~/web/vim/useVimNavigation';

import '~/web/assets/styles/styles.css';
import '@visor/ui/assets/styles/tokens.css';
import '@visor/ui/assets/styles/typography.css';
import '@visor/ui/assets/styles/components.css';

import { JiraView } from './JiraView';
import { JiraSearchSchema } from './search';

// The Jira view alone, over whatever backend the browser test serves, with settings read first as
// the app's workspace reads them.
const client = new QueryClient({
  defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false, staleTime: Infinity } },
});

// Vim navigation as the app's root mounts it; `?vim` turns it on.
const Root = () => {
  useVimNavigation();

  return <Outlet />;
};

if (new URLSearchParams(location.search).has('vim')) setVimMode(true);

// `?mapping` loads the workflow mapping and its styles first, as visiting Settings, Jira does: the
// app never unloads a stylesheet, so the board has to look the same after it.
if (new URLSearchParams(location.search).has('mapping')) await import('./WorkflowMapping');

const root = createRootRoute({ component: Root });
const workspace = createRoute({ getParentRoute: () => root, id: '_workspace' });

const router = createRouter({
  routeTree: root.addChildren([
    workspace.addChildren([
      createRoute({
        getParentRoute: () => workspace,
        path: '/jira/',
        validateSearch: JiraSearchSchema,
        component: () => (
          <main id="main-content">
            <JiraView />
          </main>
        ),
      }),
    ]),
  ]),
  history: createMemoryHistory({ initialEntries: ['/jira/'] }),
});

const container = document.getElementById('root');

await client.fetchQuery(settingsOptions);

if (container)
  createRoot(container).render(
    <PreferencesProvider>
      <QueryClientProvider client={client}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </PreferencesProvider>,
  );
