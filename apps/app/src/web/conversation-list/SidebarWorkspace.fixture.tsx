import { Outlet } from '@tanstack/react-router';

import { sidebarRoutesBackend } from '@/web/shell/sidebar-routes-backend.fixture';
import {
  sidebarRoutesClient,
  SidebarRoutesProviders,
  sidebarRoutesTree,
} from '@/web/shell/SidebarRoutes.fixture';
import { renderWebComponent } from '@/web/testing/render.fixture';

/**
 * Renders the sidebar at `/development` in process, as `openSidebar` opens it in Chrome, for
 * `query`'s options. `titles` holds each chat the backend was asked to rename.
 */
export const renderSidebar = async (query = '') => {
  const backend = sidebarRoutesBackend(query);

  const view = await renderWebComponent(
    <SidebarRoutesProviders>
      <Outlet />
    </SidebarRoutesProviders>,
    {
      dashboard: null,
      queryClient: sidebarRoutesClient(new URLSearchParams(query)),
      route: '/development',
      routes: (root) => sidebarRoutesTree(root),
      handleRequest: backend.handleRequest,
    },
  );

  return { ...view, titles: backend.titles, path: () => view.router.state.location.pathname };
};
