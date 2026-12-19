import '~/web/assets/styles/styles.css';
import '@visor/ui/assets/styles/typography.css';
import '@visor/ui/assets/styles/tokens.css';
import '@visor/ui/assets/styles/components.css';
import '@visor/ui/assets/styles/motion.css';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from '@tanstack/react-router';
import { Button } from 'react-aria-components';
import { createRoot } from 'react-dom/client';

import { setVimMode } from '~/web/keys/vim-mode.fixture';
import { PreferencesProvider } from '~/web/preferences/PreferencesProvider';
import { LeaderKeys } from '~/web/vim/LeaderKeys';
import { useVimNavigation } from '~/web/vim/useVimNavigation';

import { ProviderUsagePage } from './ProviderUsagePage';
import { rememberOverviewRange, rememberProviderRange, UsageSearchSchema } from './range-search';
import { UsageView } from './UsageView';

const search = new URLSearchParams(location.search);

setVimMode(search.has('vim'));

const viewport = document.createElement('meta');

viewport.name = 'viewport';
viewport.content = 'width=device-width, initial-scale=1';
document.head.append(viewport);

const client = new QueryClient({
  defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
});

const Frame = () => {
  useVimNavigation();

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100vh' }}>
      <LeaderKeys />
      <header className="topbar" data-vim-pane data-vim-controls>
        <Button id="topbar-button">Top bar</Button>
      </header>
      <main
        id="main-content"
        className="main-content"
        tabIndex={-1}
        style={{
          flex: 1,
          width: '100%',
          minHeight: 0,
          overflow: 'auto',
          scrollbarGutter: 'stable',
        }}
      >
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
    path: '/usage/',
    validateSearch: UsageSearchSchema,
    beforeLoad: rememberOverviewRange,
    component: UsageView,
  }),
  createRoute({
    getParentRoute: () => workspace,
    path: '/usage/$provider',
    validateSearch: UsageSearchSchema,
    beforeLoad: ({ search: entered, cause, params }) =>
      rememberProviderRange({ search: entered, cause }, params),
    component: ProviderUsagePage,
  }),
  createRoute({ getParentRoute: () => workspace, path: '/chat/$key', component: () => null }),
];

const router = createRouter({
  routeTree: root.addChildren([workspace.addChildren(routes)]),
  history: createMemoryHistory({ initialEntries: [search.get('route') ?? '/usage/'] }),
});

Object.assign(window, { usageRouter: router });

const element = document.getElementById('root');

if (element) {
  createRoot(element).render(
    <PreferencesProvider>
      <QueryClientProvider client={client}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </PreferencesProvider>,
  );
}
