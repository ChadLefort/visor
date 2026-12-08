import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import { dashboard } from '@visor/shared/home/dashboard.fixture';
import { Toasts } from '@visor/ui/toasts/Toasts';
import { createRoot } from 'react-dom/client';

import { DASHBOARD_KEY } from '~/web/data/query-keys';
import { PreferencesProvider } from '~/web/preferences/PreferencesProvider';

import { SidebarResizeHarness } from './SidebarResizeHarness.fixture';
import '../assets/mobile.css';
import '../assets/focus.css';
import '~/web/shell/assets/sidebar.css';

// Fixture pages leave out tokens.css, so the touch target their rules read is set here.
document.documentElement.style.setProperty('--touch-target', '44px');

const viewport = document.createElement('meta');

viewport.name = 'viewport';
viewport.content = 'width=device-width, initial-scale=1';
document.head.append(viewport);

const style = document.createElement('style');

style.textContent = '*{box-sizing:border-box}body{margin:0}';
document.head.prepend(style);

const client = new QueryClient({ defaultOptions: { queries: { enabled: false, retry: false } } });

const loadingAppearance = fetch('/fixture-appearance')
  .then((response) => response.json())
  .then((appearance: unknown) => client.setQueryData(DASHBOARD_KEY, { ...dashboard, appearance }));

if (!new URLSearchParams(location.search).has('delayed-appearance')) await loadingAppearance;

const router = createRouter({
  routeTree: createRootRoute({ component: SidebarResizeHarness }),
  history: createMemoryHistory({ initialEntries: ['/'] }),
});

await router.load();

const root = document.getElementById('root');

if (root) {
  createRoot(root).render(
    <PreferencesProvider>
      <QueryClientProvider client={client}>
        <RouterProvider router={router} />
        <Toasts />
      </QueryClientProvider>
    </PreferencesProvider>,
  );
}
