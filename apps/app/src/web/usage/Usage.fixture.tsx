import { openPage } from '~/web/testing/page.fixture';
import '@visor/ui/assets/styles/motion.css';

import { QueryClient } from '@tanstack/react-query';
import { createRootRoute, createRoute, Outlet } from '@tanstack/react-router';
import { Button } from 'react-aria-components';

import { setVimMode } from '~/web/keys/vim-mode.fixture';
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

const router = await openPage(root.addChildren([workspace.addChildren(routes)]), {
  route: search.get('route') ?? '/usage/',
  client,
});

Object.assign(window, { usageRouter: router });
