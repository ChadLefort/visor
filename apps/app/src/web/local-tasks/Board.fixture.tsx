import { PreferencesProvider } from '@/web/preferences/PreferencesProvider';
import '@/web/assets/styles/styles.css';
import '@/web/dashboard/assets/mobile.css';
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
import { createRoot } from 'react-dom/client';

import { useDashboard } from '@/web/data/dashboard';

import { Board } from './Board';
import { BoardSkeleton } from './BoardSkeleton';

// The Board as the workspace shows it: its skeleton until the dashboard lands, then the lanes.
const BoardPage = () => {
  const dashboard = useDashboard().data;

  return dashboard ? <Board dashboard={dashboard} onSelect={() => {}} /> : <BoardSkeleton />;
};

const element = document.getElementById('root');

if (element) {
  const viewport = document.createElement('meta');

  viewport.name = 'viewport';
  viewport.content = 'width=device-width, initial-scale=1';
  document.head.append(viewport);
  // The Board fills the window, as the workspace lays it out.
  document.documentElement.dataset.layout = 'board';

  const root = createRootRoute({
    component: () => (
      <div className="app-shell" data-app-shell>
        <div className="workspace-main" style={{ flex: 1, minWidth: 0 }}>
          <main id="main-content" className="main-content main-content-board" tabIndex={-1}>
            <Outlet />
          </main>
        </div>
      </div>
    ),
  });

  const board = createRoute({ getParentRoute: () => root, path: '/board', component: BoardPage });

  const router = createRouter({
    routeTree: root.addChildren([board]),
    history: createMemoryHistory({ initialEntries: ['/board'] }),
  });

  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
  });

  createRoot(element).render(
    <PreferencesProvider>
      <QueryClientProvider client={client}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </PreferencesProvider>,
  );
}
