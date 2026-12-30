import { QueryClient } from '@tanstack/react-query';
import { createRootRoute, createRoute, Outlet } from '@tanstack/react-router';
import { Button } from 'react-aria-components';

import { setVimMode } from '~/web/keys/vim-mode.fixture';
import { openPage } from '~/web/testing/page.fixture';
import { LeaderKeys } from '~/web/vim/LeaderKeys';
import { useVimNavigation } from '~/web/vim/useVimNavigation';

import { rememberOverviewRange, rememberServerRange, ServersSearchSchema } from './range-search';
import { ServerPage } from './ServerPage';
import { ServersView } from './ServersView';

setVimMode(new URLSearchParams(location.search).has('vim'));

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
    beforeLoad: ({ search, cause, params }) => rememberServerRange({ search, cause }, params),
    component: ServerPage,
  }),
];

const router = await openPage(root.addChildren([workspace.addChildren(routes)]), {
  route: new URLSearchParams(location.search).get('route') ?? '/servers/',
  client,
});

Object.assign(window, { serversRouter: router });
