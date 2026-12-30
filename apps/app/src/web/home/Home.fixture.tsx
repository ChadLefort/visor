import { openPage } from '~/web/testing/page.fixture';
import '~/web/chats/assets/chat.css';
import { QueryClient } from '@tanstack/react-query';
import { createRootRoute, createRoute, Outlet, useLocation } from '@tanstack/react-router';
import type { AnyRootRoute } from '@tanstack/react-router';
import { ContextMenuProvider } from '@visor/ui/context-menu/ContextMenu';
import { Toasts } from '@visor/ui/toasts/Toasts';
import type { ReactNode } from 'react';

import { DASHBOARD_KEY } from '~/web/data/query-keys';
import { useWindowLayout } from '~/web/shared/layout/useWindowLayout';
import { holdWorkspaceMain } from '~/web/shell/workspace-elements';
import { VimKeys } from '~/web/vim/VimKeys.fixture';

import { HomeOverview } from './HomeOverview';

export const HomeShell = () => {
  const location = useLocation();

  return (
    <div className="app-shell" data-location={`${location.pathname}${location.searchStr}`}>
      <VimKeys />
      <div className="workspace-main" ref={holdWorkspaceMain}>
        <main className="main-content">
          <Outlet />
        </main>
      </div>
    </div>
  );
};

const Home = () => {
  useWindowLayout('new-chat');

  return (
    <section className="new-chat">
      <div className="new-chat-splash">
        <h1>Afternoon, Chell</h1>
        <HomeOverview />
      </div>
    </section>
  );
};

export const homeRoutes = (root: AnyRootRoute) => [
  createRoute({ getParentRoute: () => root, path: '/', component: Home }),
  createRoute({
    getParentRoute: () => root,
    path: '$',
    component: () => <p>Somewhere else</p>,
  }),
];

export const HomeProviders = ({ children }: { children: ReactNode }) => (
  <ContextMenuProvider>
    {children}
    <Toasts />
  </ContextMenuProvider>
);

if (document.getElementById('root')) {
  const viewport = document.createElement('meta');

  viewport.name = 'viewport';
  viewport.content = 'width=device-width, initial-scale=1';
  document.head.append(viewport);

  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false, refetchOnWindowFocus: false },
      mutations: { retry: false },
    },
  });

  Object.assign(window, {
    refetchDashboard: () => client.invalidateQueries({ queryKey: DASHBOARD_KEY }),
  });

  const root = createRootRoute({
    component: () => (
      <HomeProviders>
        <HomeShell />
      </HomeProviders>
    ),
  });

  await openPage(root.addChildren(homeRoutes(root)), { client });
}
