import { QueryClient } from '@tanstack/react-query';
import { createRootRoute, createRoute, Outlet, useLocation } from '@tanstack/react-router';
import type { AnyRootRoute } from '@tanstack/react-router';

import { Route } from '~/routes/_workspace.calendar';
import { DASHBOARD_KEY } from '~/web/data/query-keys';
import { holdWorkspaceMain } from '~/web/shell/workspace-elements';
import { openPage } from '~/web/testing/page.fixture';
import { VimKeys } from '~/web/vim/VimKeys.fixture';

import { CalendarPage } from './CalendarPage';
import { fixtureCronDashboard, fixtureDashboard } from './event.fixture';
import { CALENDAR_KEY } from './hooks';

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

export const calendarClient = (crons: boolean) => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
  });

  client.setQueryDefaults(DASHBOARD_KEY, { enabled: false });
  client.setQueryData(DASHBOARD_KEY, crons ? fixtureCronDashboard : fixtureDashboard);

  return client;
};

if (document.getElementById('root')) {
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

  await openPage(root.addChildren(calendarRoutes(root)), {
    route: `/calendar?${initialSearch}`,
    client,
  });
}
