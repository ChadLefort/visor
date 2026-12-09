import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import { createRoot } from 'react-dom/client';

import { PreferencesProvider } from '~/web/preferences/PreferencesProvider';
import { markSwitched } from '~/web/pwa/launch-protocol.fixture';

import { WorkspaceLoading } from './WorkspaceLoading';

import '~/web/assets/styles/styles.css';
import '@visor/ui/assets/styles/typography.css';
import '@visor/ui/assets/styles/tokens.css';
import '@visor/ui/assets/styles/components.css';

// The workspace loading on Projects, after a switch when the page's search says so, as the head
// script marks the page.
const container = document.getElementById('root');

if (new URLSearchParams(location.search).has('switched')) markSwitched();

if (container) {
  const root = createRootRoute();

  const page = createRoute({
    getParentRoute: () => root,
    path: '/projects',
    component: () => <WorkspaceLoading label="Connecting to Visor" />,
  });

  const router = createRouter({
    routeTree: root.addChildren([page]),
    history: createMemoryHistory({ initialEntries: ['/projects'] }),
  });

  createRoot(container).render(
    <PreferencesProvider>
      <RouterProvider router={router} />
    </PreferencesProvider>,
  );
}
