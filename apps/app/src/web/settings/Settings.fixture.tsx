import { DASHBOARD_KEY, SESSION_KEY } from '@/web/data/query-keys';
import { PreferencesProvider } from '@/web/preferences/PreferencesProvider';
import '@/web/assets/styles/styles.css';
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
} from '@tanstack/react-router';
import type { Session } from '@visor/shared/auth';
import type { Dashboard } from '@visor/shared/dashboard';
import { VIEWS } from '@visor/shared/views';
import { keysFor } from '@visor/ui/keys/keymap';
import { Toasts } from '@visor/ui/Toasts';
import { TooltipInset } from '@visor/ui/tooltip-inset';
import { createRoot } from 'react-dom/client';

import { fakeDesktopBridge } from '@/desktop/bridge.fixture';
import type { DesktopMenuAction } from '@/desktop/menu';
import { CommandPalette, openCommandPalette } from '@/web/commands/CommandPalette';
import { useDesktopFrame, useDesktopMenu } from '@/web/commands/useDesktopMenu';
import { ViewGate } from '@/web/dashboard/ViewGate';
import { KeymapSync } from '@/web/keys/KeymapSync';
import { setVimMode } from '@/web/keys/vim-preference';
import { dashboard, generalTicket } from '@/web/local-tasks/test-fixtures';
import { DashboardSearchSchema } from '@/web/router/search';
import { useDashboardView } from '@/web/router/workspace-state';
import { SidebarRail } from '@/web/shell/SidebarRail';
import { useSidebarCommand } from '@/web/shell/useSidebarCommand';
import { useSidebarLayout } from '@/web/shell/useSidebarLayout';
import { useThemeSync } from '@/web/themes/apply';
import { LeaderKeys } from '@/web/vim/LeaderKeys';
import { useVimNavigation } from '@/web/vim/useVimNavigation';
import { changeWindowLook } from '@/web/window-look/useWindowLook';
import '@/web/assets/styles/desktop-frame.css';

import { CustomizeHomeSearchSchema } from '@/web/home/customize/customize-search';
import { CustomizeHome } from '@/web/home/customize/CustomizeHome';

import { ScreensSearchSchema } from './frame/screens-search';
import { ScreensPage } from './frame/ScreensPage';
import { requireSection, SectionSearchSchema } from './routes';
import { preloadSectionPage } from './section-pages';
import { SectionPage } from './SectionPage';
import { SettingsIndex, SettingsPage } from './SettingsPage';

const owner: Session = {
  authenticated: true,
  requiresAuth: false,
  owner: { id: 'fixture-owner-id', username: 'fixture-owner', name: 'Fixture Owner' },
};

const chat = { ...generalTicket, kind: 'chat' as const, updatedAt: '2026-11-01T00:00:00.000Z' };

/** The owner's dashboard: a palette key of their own, and a plain and a project chat. */
export const settingsDashboard: Dashboard = {
  ...dashboard,
  keybindings: { 'app.palette': ['Mod+Shift+k'] },
  appearance: { theme: 'one-dark', custom: [] },
  chats: [
    { ...chat, key: 'chat-plain', summary: 'Plain conversation' },
    { ...chat, key: 'chat-project', summary: 'Project conversation', repository: '/workspace/pi' },
  ],
  projects: [{ path: '/workspace/pi', name: 'Visor project' }],
};

/** A query client holding the owner's session, which fetches each query once. */
export const settingsQueryClient = () => {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false, retryOnMount: false, refetchOnMount: false, staleTime: Infinity },
    },
  });

  client.setQueryData(SESSION_KEY, owner);

  return client;
};

/** The Mac app's side of its menus: what the page last sent, and a way to pick an item. */
export const settingsDesktop = (frame = false) => {
  const menu: { keys: unknown[]; views: unknown[]; pick?: (action: DesktopMenuAction) => void } = {
    keys: [],
    views: [],
  };

  const bridge = fakeDesktopBridge({
    capabilities: { notifications: false, windowLook: false, frame },
    setMenuKeys: (keys) => menu.keys.push(keys),
    setMenuViews: (views) => menu.views.push(views),
    onMenu: (listener) => {
      menu.pick = listener;

      return () => {};
    },
  });

  return { menu, bridge };
};

// The workspace's rail and palette, and the view the path names, behind its gate.
const Workspace = () => {
  const [view] = useDashboardView();
  const layout = useSidebarLayout();

  useSidebarCommand(layout);

  return (
    <div className="fixture-workspace">
      <SidebarRail contentId="fixture-view" layout={layout} />
      <main id="fixture-view">
        <ViewGate view={view}>
          <p className="fixture-view">{view}</p>
        </ViewGate>
      </main>
    </div>
  );
};

// What the app's root route mounts for every page.
export const SettingsRoot = () => {
  useDesktopMenu();
  useThemeSync();
  useVimNavigation();

  const tooltipInset = useDesktopFrame();

  return (
    <TooltipInset value={tooltipInset}>
      <Outlet />
      <KeymapSync />
      <CommandPalette />
      <LeaderKeys />
      <Toasts />
    </TooltipInset>
  );
};

/** Settings and its sections, and the workspace's views beside them, under the app's root. */
export const settingsRoutes = (root: AnyRootRoute) => {
  const settings = createRoute({
    getParentRoute: () => root,
    path: '/settings',
    validateSearch: DashboardSearchSchema,
    component: SettingsPage,
  });

  const index = createRoute({
    getParentRoute: () => settings,
    path: '/',
    component: SettingsIndex,
  });

  const section = createRoute({
    getParentRoute: () => settings,
    path: '$section',
    validateSearch: SectionSearchSchema,
    beforeLoad: requireSection,
    loader: preloadSectionPage,
    component: SectionPage,
  });

  // The frame's screens editor, a page of its own beside Settings.
  const frameScreens = createRoute({
    getParentRoute: () => root,
    path: '/settings/frame/screens',
    validateSearch: ScreensSearchSchema,
    component: ScreensPage,
  });

  // Customize Home, a page of its own beside Settings too.
  const customizeHome = createRoute({
    getParentRoute: () => root,
    path: '/settings/home',
    validateSearch: CustomizeHomeSearchSchema,
    component: CustomizeHome,
  });

  const workspace = ['/', ...VIEWS.map(({ path }) => path)].map((path) =>
    createRoute({ getParentRoute: () => root, path, component: Workspace }),
  );

  return [settings.addChildren([index, section]), frameScreens, customizeHome, ...workspace];
};

const element = document.getElementById('root');

if (element) {
  const viewport = document.createElement('meta');

  viewport.name = 'viewport';
  viewport.content = 'width=device-width, initial-scale=1';
  document.head.append(viewport);

  const client = settingsQueryClient();

  client.setQueryData<Dashboard>(DASHBOARD_KEY, settingsDashboard);

  // The layout checks run in the Mac app's frameless window.
  const frame = new URLSearchParams(location.search).has('layout');

  if (frame) {
    const appearance = await fetch('/fixture-appearance').then((response) => response.json());

    client.setQueryData<Dashboard>(
      DASHBOARD_KEY,
      (saved) =>
        saved && {
          ...saved,
          appearance,
          projects: Array.from({ length: 40 }, (_, index) => ({
            name: `project-${index + 1}`,
            path: `/fixture/projects/project-${index + 1}`,
          })),
        },
    );
  }

  const { menu, bridge } = settingsDesktop(frame);

  const root = createRootRoute({ component: SettingsRoot });

  const router = createRouter({
    context: { queryClient: client },
    routeTree: root.addChildren(settingsRoutes(root)),
    history: createMemoryHistory({
      initialEntries: [new URLSearchParams(location.search).get('at') ?? '/settings'],
    }),
  });

  Object.assign(window, {
    setVimMode,
    changeWindowLook,
    queryClient: client,
    menu,
    keysFor,
    visorDesktop: bridge,
    router,
    openCommandPalette,
  });

  createRoot(element).render(
    <PreferencesProvider>
      <QueryClientProvider client={client}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </PreferencesProvider>,
  );
}
