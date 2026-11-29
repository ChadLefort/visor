import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import { createRoot } from 'react-dom/client';

import { PreferencesProvider } from '~/web/preferences/PreferencesProvider';

import '~/web/assets/styles/styles.css';
import '@visor/ui/assets/styles/tokens.css';
import '@visor/ui/assets/styles/typography.css';
import '@visor/ui/assets/styles/components.css';

import { ConnectorsPanel } from './ConnectorsPanel';

const client = new QueryClient({
  defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
});

// Bot, Connectors on its own, with Servers there for Beszel's link to reach.
const root = createRootRoute();

const routes = [
  createRoute({ getParentRoute: () => root, path: '/bot/connectors', component: ConnectorsPanel }),
  createRoute({ getParentRoute: () => root, path: '/servers', component: () => <h1>Servers</h1> }),
];

const router = createRouter({
  routeTree: root.addChildren(routes),
  history: createMemoryHistory({ initialEntries: ['/bot/connectors'] }),
});

const container = document.getElementById('root');

if (container) {
  createRoot(container).render(
    <PreferencesProvider>
      <QueryClientProvider client={client}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </PreferencesProvider>,
  );
}
