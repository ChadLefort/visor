import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRouteWithContext,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from '@tanstack/react-router';
import { rememberCodeView } from '@visor/editor/browser/memory';
import { EditorHostContext } from '@visor/editor/host';
import { codeKeys } from '@visor/editor/queries';
import { editorSettings } from '@visor/editor/settings/store';
import { ContextMenuProvider } from '@visor/ui/context-menu/ContextMenu';
import { NavigationSheet } from '@visor/ui/responsive/navigation-sheet';
import { Toasts } from '@visor/ui/toasts/Toasts';
import { createRoot } from 'react-dom/client';

import { Route as WorkspaceCodeRoute } from '~/routes/_workspace.code';
import { editorHost } from '~/web/code/editor-host';
import { DASHBOARD_KEY } from '~/web/data/query-keys';
import { PaneContext } from '~/web/panes/window/pane-window';
import { PreferencesProvider } from '~/web/preferences/PreferencesProvider';
import { DashboardSearchSchema } from '~/web/router/search';

import '~/web/assets/styles/styles.css';
import '@visor/ui/assets/styles/tokens.css';
import '@visor/ui/assets/styles/components.css';

const mode = new URLSearchParams(location.search).get('mode') ?? 'fallback';
const WORKTREE = '/worktrees/PROJ-1-nav';
const MAIN = '/repos/bookshop';
const ORPHAN = '/repos/removed-project';

if (mode === 'fallback' || mode === 'empty-main') {
  rememberCodeView({ folder: WORKTREE, file: 'src/stale.ts', line: 12 });
}

if (mode === 'dirty') {
  editorSettings.setState({ inApp: true });
}

const initialEntries =
  mode === 'no-fallback' || mode === 'paned'
    ? ['/work', `/code?folder=${encodeURIComponent(ORPHAN)}&file=src%2Fgone.ts`]
    : mode === 'dirty'
      ? ['/work', `/code?folder=${encodeURIComponent(WORKTREE)}&file=src%2Fnotes.ts`]
      : ['/work', '/code'];

const history = createMemoryHistory({ initialEntries });
const root = createRootRouteWithContext<{ queryClient: QueryClient }>()();

const workspaceRoute = createRoute({
  getParentRoute: () => root,
  id: '_workspace',
  validateSearch: DashboardSearchSchema,
  component: () => (
    <NavigationSheet value={false}>
      <PaneContext
        value={mode === 'paned' ? { id: 'a0000000', current: true, tiled: true } : undefined}
      >
        <Outlet />
      </PaneContext>
    </NavigationSheet>
  ),
});

const workRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: '/work',
  component: () => (
    <section>
      <h1>Work</h1>
      <button type="button" onClick={() => void router.navigate({ to: '/code' })}>
        Open Code
      </button>
    </section>
  ),
});

const codeRoute = WorkspaceCodeRoute.update({
  id: '/code',
  path: '/code',
  getParentRoute: () => workspaceRoute,
} as never);

const client = new QueryClient({
  defaultOptions: { queries: { retry: false } },
});

const router = createRouter({
  routeTree: root.addChildren([workspaceRoute.addChildren([workRoute, codeRoute])]),
  history,
  context: { queryClient: client },
});

Object.assign(window, {
  routeLocation: () => ({
    search: router.state.location.search,
    historyLength: history.length,
  }),
  goBack: () => history.back(),
  openWork: () => router.navigate({ to: '/work' }),
  refetchTrees: () => client.refetchQueries({ queryKey: codeKeys.tree(WORKTREE) }),
});

client.setQueryData(DASHBOARD_KEY, {
  tickets: [
    {
      key: 'PROJ-1',
      kind: 'coding',
      summary: 'Navigation update',
      status: 'completed',
      stage: 'review',
      workspace: WORKTREE,
      repository: MAIN,
      branch: 'PROJ-1-nav',
      createdAt: '2026-11-01T00:00:00Z',
      updatedAt: '2026-11-01T00:00:00Z',
    },
  ],
  projects: [{ path: MAIN, name: 'Bookshop', color: 'default', icon: 'auto' }],
});

const element = document.createElement('main');

document.body.append(element);
element.style.cssText = 'display:flex;flex-direction:column;height:100vh';

await router.load();

createRoot(element).render(
  <PreferencesProvider>
    <QueryClientProvider client={client}>
      <EditorHostContext value={editorHost}>
        <ContextMenuProvider>
          <RouterProvider router={router} />
          <Toasts />
        </ContextMenuProvider>
      </EditorHostContext>
    </QueryClientProvider>
  </PreferencesProvider>,
);
