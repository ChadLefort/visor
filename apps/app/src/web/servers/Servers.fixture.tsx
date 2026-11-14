import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from '@tanstack/react-router';
import { Button } from '@visor/ui/controls';
import { createRoot } from 'react-dom/client';

import { setVimMode } from '@/web/keys/vim-preference';
import { PreferencesProvider } from '@/web/preferences/PreferencesProvider';
import { LeaderKeys } from '@/web/vim/LeaderKeys';
import { useVimNavigation } from '@/web/vim/useVimNavigation';

import '@/web/assets/styles/styles.css';
import '@visor/ui/assets/styles/tokens.css';
import '@visor/ui/assets/styles/typography.css';
import '@visor/ui/assets/styles/components.css';

import { rememberOverviewRange, rememberServerRange, ServersSearchSchema } from './range-search';
import { ServerPage } from './ServerPage';
import { ServersView } from './ServersView';

setVimMode(new URLSearchParams(location.search).has('vim'));

const client = new QueryClient({
  defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
});

// The app's frame as panes see it: a top bar above the main content, which holds the page.
const Frame = () => {
  useVimNavigation();

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100vh' }}>
      <LeaderKeys />
      <header className="topbar" data-vim-pane data-vim-controls>
        <Button id="topbar-button">Top bar</Button>
      </header>
      <main id="main-content" tabIndex={-1} style={{ flex: 1, minHeight: 0, overflow: 'auto' }}>
        <Outlet />
      </main>
    </div>
  );
};

const root = createRootRoute({ component: Frame });
const workspace = createRoute({ getParentRoute: () => root, id: '_workspace' });

const routes = [
  createRoute({
    getParentRoute: () => workspace,
    path: '/servers/',
    validateSearch: ServersSearchSchema,
    beforeLoad: rememberOverviewRange,
    component: ServersView,
  }),
  createRoute({
    getParentRoute: () => workspace,
    path: '/servers/$id',
    validateSearch: ServersSearchSchema,
    beforeLoad: ({ search, cause, params }) => rememberServerRange({ search, cause, params }),
    component: ServerPage,
  }),
  createRoute({
    getParentRoute: () => workspace,
    path: '/bot/connectors',
    component: () => null,
  }),
];

const router = createRouter({
  routeTree: root.addChildren([workspace.addChildren(routes)]),
  history: createMemoryHistory({
    initialEntries: [new URLSearchParams(location.search).get('route') ?? '/servers/'],
  }),
});

Object.assign(window, { serversRouter: router });

const container = document.getElementById('root');

if (container)
  createRoot(container).render(
    <PreferencesProvider>
      <QueryClientProvider client={client}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </PreferencesProvider>,
  );
