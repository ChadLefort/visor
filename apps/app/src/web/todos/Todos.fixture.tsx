import { PreferencesProvider } from '@/web/preferences/PreferencesProvider';
import '@/web/assets/styles/styles.css';
import { holdWorkspaceMain } from '@/web/shell/workspace-elements';
import { useThemeSync } from '@/web/themes/apply';
import { VimKeys } from '@/web/vim/VimKeys.fixture';
import '@visor/ui/assets/styles/typography.css';
import '@visor/ui/assets/styles/tokens.css';
import '@visor/ui/assets/styles/components.css';
import '@visor/ui/assets/styles/motion.css';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  type AnyRootRoute,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Link,
  Outlet,
  RouterProvider,
  useLocation,
} from '@tanstack/react-router';
import { runShortcut } from '@visor/ui/commands/registry';
import { IconButton } from '@visor/ui/controls';
import { useIsMobile } from '@visor/ui/useIsMobile';
import { Bell } from 'lucide-react';
import { createRoot } from 'react-dom/client';

import { rememberTodoFilters, TodosSearchSchema } from './todos-search';
import { TodosPage } from './TodosPage';

/**
 * The app shell around the page, naming where the router is. With `frame` it has the workspace's
 * sidebar on a wide screen and its top bar, whose controls sit past the page's narrow column.
 */
export const TodosShell = ({ frame = false }: { frame?: boolean }) => {
  const location = useLocation();

  // The theme the dashboard names, as the app draws it, for a page seen in a light theme.
  useThemeSync();

  const isMobile = useIsMobile();

  return (
    <div
      className="app-shell"
      data-location={`${location.pathname}${location.searchStr}`}
      data-app-shell
    >
      <VimKeys />
      {frame && !isMobile && (
        <aside aria-label="Sidebar" style={{ width: 280, padding: 16 }}>
          {/* Below the top bar, as the sidebar's lists are. */}
          <nav aria-label="Workspace views" style={{ marginTop: 80 }}>
            <Link to="/development">Development</Link>
          </nav>
        </aside>
      )}
      <div className="workspace-main" ref={holdWorkspaceMain}>
        {frame && (
          <header className="topbar">
            {/* A pane of its own, so the top bar is a frame and moves start from its focus. */}
            <section aria-label="Overview">
              <Link to="/development">2 need you</Link>
            </section>
            <IconButton label="Notifications">
              <Bell size={18} aria-hidden="true" />
            </IconButton>
          </header>
        )}
        <main id="main-content" className="main-content" tabIndex={-1}>
          <Outlet />
        </main>
      </div>
    </div>
  );
};

/** The todos page under the workspace, beside a destination for anywhere else it links. */
export const todosRoutes = (root: AnyRootRoute) => {
  const workspace = createRoute({ getParentRoute: () => root, id: '_workspace' });

  const todos = createRoute({
    getParentRoute: () => workspace,
    path: '/todos',
    component: TodosPage,
    validateSearch: TodosSearchSchema,
    beforeLoad: rememberTodoFilters,
  });

  const destination = createRoute({
    getParentRoute: () => workspace,
    path: '$',
    component: () => <p>Normal workspace destination</p>,
  });

  return [workspace.addChildren([todos, destination])];
};

const element = document.getElementById('root');

if (element) {
  const viewport = document.createElement('meta');

  viewport.name = 'viewport';
  viewport.content = 'width=device-width, initial-scale=1';
  document.head.append(viewport);
  // The app's shortcuts, like ⌘F for the search, as the command palette runs them.
  document.addEventListener('keydown', (event) => {
    if (!event.defaultPrevented && runShortcut(event)) event.preventDefault();
  });

  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false, refetchOnWindowFocus: false },
      mutations: { retry: false },
    },
  });

  const root = createRootRoute({ component: () => <TodosShell frame /> });

  const router = createRouter({
    routeTree: root.addChildren(todosRoutes(root)),
    history: createMemoryHistory({ initialEntries: [`/todos${location.search}`] }),
  });

  createRoot(element).render(
    <PreferencesProvider>
      <QueryClientProvider client={client}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </PreferencesProvider>,
  );
}
