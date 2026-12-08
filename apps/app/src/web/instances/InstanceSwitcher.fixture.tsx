import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import { createRoot } from 'react-dom/client';

import { fakeDesktopBridge } from '~/desktop/bridge.fixture';
import { DASHBOARD_KEY } from '~/web/data/query-keys';
import { PreferencesProvider } from '~/web/preferences/PreferencesProvider';

import '~/web/assets/styles/styles.css';
import '@visor/ui/assets/styles/typography.css';
import '@visor/ui/assets/styles/tokens.css';
import '@visor/ui/assets/styles/components.css';
import '~/web/instances/assets/instances.css';
import { dashboard } from '@visor/shared/home/dashboard.fixture';

import { InstanceSwitcher } from './InstanceSwitcher';
import { NavigationMenuExamples } from './NavigationMenuExamples.fixture';

const viewport = document.createElement('meta');

viewport.name = 'viewport';
viewport.content = 'width=device-width, initial-scale=1';
document.head.append(viewport);

const mode = new URL(location.href).searchParams.get('mode') ?? 'instances';
const project = { name: 'Site', path: '/repos/site' };
const fixtureDashboard = { ...dashboard, projects: [project] };

const client = new QueryClient({
  defaultOptions: { queries: { retry: false, staleTime: Infinity } },
});

client.setQueryData(DASHBOARD_KEY, fixtureDashboard);
client.setQueryData(['instances', 'status'], {
  'https://online.example.com': true,
  'https://offline.example.com': false,
});
window.visorDesktop = fakeDesktopBridge({
  instances: [
    { name: 'Home', url: location.origin },
    { name: 'Online', url: 'https://online.example.com' },
    { name: 'Offline', url: 'https://offline.example.com' },
    ...Array.from({ length: 24 }, (_, index) => ({
      name: `Device ${index + 1}`,
      url: `https://device-${index + 1}.example.com`,
    })),
  ],
  switchInstance: (url) => {
    document.querySelector('output')?.replaceChildren(url);
  },
});

const EXAMPLES = new Set(['projects', 'jira', 'folders', 'deploy', 'artifact', 'artifact-page']);

const Fixture = () => {
  if (EXAMPLES.has(mode)) return <NavigationMenuExamples mode={mode} />;

  return (
    <>
      <output />
      <InstanceSwitcher />
    </>
  );
};

const root = createRootRoute();
const index = createRoute({ getParentRoute: () => root, path: '/', component: Fixture });

const router = createRouter({
  routeTree: root.addChildren([index]),
  history: createMemoryHistory({ initialEntries: ['/'] }),
});

await router.load();

const element = document.getElementById('root');

if (element) {
  createRoot(element).render(
    <PreferencesProvider>
      <QueryClientProvider client={client}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </PreferencesProvider>,
  );
}
