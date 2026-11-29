import { Outlet } from '@tanstack/react-router';

import type { DesktopBrowserBridge } from '~/desktop/interactions';
import { sidebarRoutesBackend } from '~/web/shell/sidebar-routes-backend.fixture';
import {
  sidebarRoutesClient,
  SidebarRoutesProviders,
  sidebarRoutesTree,
} from '~/web/shell/SidebarRoutes.fixture';
import { needsLanded, renderWebComponent } from '~/web/testing/render.fixture';

export const renderSidebar = async (
  query = '',
  { desktop }: { desktop?: DesktopBrowserBridge } = {},
) => {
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
      desktop,
    },
  );

  await needsLanded(view.queryClient);

  return { ...view, titles: backend.titles, path: () => view.router.state.location.pathname };
};
