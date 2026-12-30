import { QueryClient } from '@tanstack/react-query';
import { createRootRoute, createRoute, Outlet } from '@tanstack/react-router';
import { EditorHostContext } from '@visor/editor/host';
import { ContextMenuProvider } from '@visor/ui/context-menu/ContextMenu';
import { Toasts } from '@visor/ui/toasts/Toasts';

import { editorHost } from '~/web/code/editor-host';
import { BulkActions } from '~/web/conversation-actions/BulkActions';
import { DashboardSearchSchema } from '~/web/router/search';
import { openPage } from '~/web/testing/page.fixture';
import { PageDots } from '~/web/window-dots/PageDots';

import { Workspace } from './Workspace';
import '@visor/ui/assets/styles/motion.css';

const viewport = document.createElement('meta');

viewport.name = 'viewport';
viewport.content = 'width=device-width, initial-scale=1';
document.head.append(viewport);

const at = new URLSearchParams(location.search).get('at') ?? '/work';

const root = createRootRoute({
  component: () => (
    <EditorHostContext value={editorHost}>
      <ContextMenuProvider>
        <BulkActions>
          <PageDots />
          <Outlet />
        </BulkActions>
        <Toasts />
      </ContextMenuProvider>
    </EditorHostContext>
  ),
});

const workspace = createRoute({
  getParentRoute: () => root,
  id: '_workspace',
  component: () => <Workspace canLogout={false} />,
  validateSearch: DashboardSearchSchema,
});

const pages = [
  '/work',
  '/work/$key',
  '/chat',
  '/chat/$key',
  '/work/edit',
  '/calendar',
  '/usage',
].map((path) => createRoute({ getParentRoute: () => workspace, path }));

const client = new QueryClient({
  defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
});

await openPage(root.addChildren([workspace.addChildren(pages)]), { route: at, client });
