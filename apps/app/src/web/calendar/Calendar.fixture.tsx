import { DASHBOARD_KEY } from '~/web/data/query-keys';
import { PreferencesProvider } from '~/web/preferences/PreferencesProvider';
import '~/web/assets/styles/styles.css';
import { holdWorkspaceMain } from '~/web/shell/workspace-elements';
import { VimKeys } from '~/web/vim/VimKeys.fixture';
import '@visor/ui/assets/styles/typography.css';
import '@visor/ui/assets/styles/tokens.css';
import '@visor/ui/assets/styles/components.css';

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
import { createRoot } from 'react-dom/client';

import { Route } from '~/routes/_workspace.calendar';

import { CalendarPage } from './CalendarPage';
import { fixtureCronDashboard, fixtureDashboard } from './event.fixture';
import { CALENDAR_KEY } from './hooks';

/** The app shell around the page, naming where the router is. */
export const CalendarShell = () => {
  const location = useLocation();

  return (
    <div
      className="app-shell"
      data-location={`${location.pathname}${location.searchStr}`}
      data-app-shell
    >
      <VimKeys />
      <div className="workspace-main" ref={holdWorkspaceMain} style={{ width: '100%' }}>
        <main className="main-content">
          <Outlet />
        </main>
      </div>
    </div>
  );
};

/** The calendar under the workspace, beside a destination for anywhere else it links. */
export const calendarRoutes = (root: AnyRootRoute) => {
  const workspace = createRoute({ getParentRoute: () => root, id: '_workspace' });

  const calendar = createRoute({
    getParentRoute: () => workspace,
    path: '/calendar',
    component: CalendarPage,
    validateSearch: Route.options.validateSearch,
  });

  const destination = createRoute({
    getParentRoute: () => workspace,
    path: '$',
    component: () => <p>Normal workspace destination</p>,
  });

  return [workspace.addChildren([calendar, destination])];
};

/** A query client holding the dashboard, with or without crons, which it never reads again. */
export const calendarClient = (crons: boolean) => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
  });

  client.setQueryDefaults(DASHBOARD_KEY, { enabled: false });
  client.setQueryData(DASHBOARD_KEY, crons ? fixtureCronDashboard : fixtureDashboard);

  return client;
};

const element = document.getElementById('root');

if (element) {
  const viewport = document.createElement('meta');

  viewport.name = 'viewport';
  viewport.content = 'width=device-width, initial-scale=1';
  document.head.append(viewport);

  const initialSearch = new URLSearchParams(location.search);
  const client = calendarClient(initialSearch.has('crons'));

  window.addEventListener('refresh-calendar', () => {
    void client.invalidateQueries({ queryKey: CALENDAR_KEY });
  });

  initialSearch.delete('crons');

  if (!initialSearch.has('date')) initialSearch.set('date', '2030-04-15');

  const root = createRootRoute({ component: CalendarShell });

  const router = createRouter({
    routeTree: root.addChildren(calendarRoutes(root)),
    history: createMemoryHistory({ initialEntries: [`/calendar?${initialSearch}`] }),
  });

  createRoot(element).render(
    <PreferencesProvider>
      <QueryClientProvider client={client}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </PreferencesProvider>,
  );
}
