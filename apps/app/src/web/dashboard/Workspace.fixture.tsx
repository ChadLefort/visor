import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import { EditorHostContext } from '@visor/editor/host';
import { ContextMenuProvider } from '@visor/ui/context-menu/ContextMenu';
import { Toasts } from '@visor/ui/Toasts';
import { createRoot } from 'react-dom/client';

import { editorHost } from '@/web/code/editor-host';
import { BulkActions } from '@/web/conversation-actions/BulkActions';
import { PreferencesProvider } from '@/web/preferences/PreferencesProvider';
import { DashboardSearchSchema } from '@/web/router/search';

import { Workspace } from './Workspace';
import '@/web/assets/styles/styles.css';
import '@visor/ui/assets/styles/typography.css';
import '@visor/ui/assets/styles/tokens.css';
import '@visor/ui/assets/styles/components.css';
import '@visor/ui/assets/styles/motion.css';

// The whole workspace, sidebar, top bar and the page, at `?at=` (Development by default), on the
// backend the test fakes, which may hold the dashboard to show it loading.
const container = document.getElementById('root');

if (container) {
  const viewport = document.createElement('meta');

  viewport.name = 'viewport';
  viewport.content = 'width=device-width, initial-scale=1';
  document.head.append(viewport);

  const at = new URLSearchParams(location.search).get('at') ?? '/development';
  const root = createRootRoute();

  const workspace = createRoute({
    getParentRoute: () => root,
    id: '_workspace',
    component: () => <Workspace canLogout={false} />,
    validateSearch: DashboardSearchSchema,
  });

  const pages = [
    '/development',
    '/development/$key',
    '/chat',
    '/chat/$key',
    '/projects',
    '/projects/edit',
    '/projects/$key',
    '/calendar',
    '/usage',
  ].map((path) => createRoute({ getParentRoute: () => workspace, path }));

  const router = createRouter({
    routeTree: root.addChildren([workspace.addChildren(pages)]),
    history: createMemoryHistory({ initialEntries: [at] }),
  });

  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
  });

  createRoot(container).render(
    <PreferencesProvider>
      <QueryClientProvider client={client}>
        <EditorHostContext value={editorHost}>
          <ContextMenuProvider>
            <BulkActions>
              <RouterProvider router={router} />
            </BulkActions>
            <Toasts />
          </ContextMenuProvider>
        </EditorHostContext>
      </QueryClientProvider>
    </PreferencesProvider>,
  );
}
