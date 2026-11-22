import { PreferencesProvider } from '@/web/preferences/PreferencesProvider';
import '@/web/assets/styles/styles.css';
import '@visor/ui/assets/styles/typography.css';
import '@visor/ui/assets/styles/tokens.css';
import '@visor/ui/assets/styles/components.css';
import '@/web/chats/assets/chat.css';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  type AnyRootRoute,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
  useLocation,
} from '@tanstack/react-router';
import { ContextMenuProvider } from '@visor/ui/context-menu/ContextMenu';
import { Toasts } from '@visor/ui/Toasts';
import type { ReactNode } from 'react';
import { createRoot } from 'react-dom/client';

import { DASHBOARD_KEY } from '@/web/data/query-keys';
import { useWindowLayout } from '@/web/shared/layout/useWindowLayout';
import { holdWorkspaceMain } from '@/web/shell/workspace-elements';
import { VimKeys } from '@/web/vim/VimKeys.fixture';

import { HomeOverview } from './HomeOverview';

/** The app shell around Home, naming where the router is. */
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

// The new chat page's window layout, so Home gets its real width and scrolls as it does there.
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

/** Home at `/`, beside a page for anywhere it links. */
export const homeRoutes = (root: AnyRootRoute) => [
  createRoute({ getParentRoute: () => root, path: '/', component: Home }),
  createRoute({
    getParentRoute: () => root,
    path: '$',
    component: () => <p>Somewhere else</p>,
  }),
];

/** What the page puts around the router beside the query client. */
export const HomeProviders = ({ children }: { children: ReactNode }) => (
  <ContextMenuProvider>
    {children}
    <Toasts />
  </ContextMenuProvider>
);

const element = document.getElementById('root');

if (element) {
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

  // Reads the dashboard again, as its stream sends a new one.
  Object.assign(window, {
    refetchDashboard: () => client.invalidateQueries({ queryKey: DASHBOARD_KEY }),
  });

  const root = createRootRoute({ component: HomeShell });

  const router = createRouter({
    routeTree: root.addChildren(homeRoutes(root)),
    history: createMemoryHistory({ initialEntries: ['/'] }),
  });

  createRoot(element).render(
    <PreferencesProvider>
      <QueryClientProvider client={client}>
        <HomeProviders>
          <RouterProvider router={router} />
        </HomeProviders>
      </QueryClientProvider>
    </PreferencesProvider>,
  );
}
