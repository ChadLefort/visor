import { QueryClient } from '@tanstack/react-query';
import { createRootRoute, createRoute } from '@tanstack/react-router';

import { fakeDesktopBridge } from '~/desktop/bridge.fixture';
import { DASHBOARD_KEY } from '~/web/data/query-keys';
import { openPage } from '~/web/testing/page.fixture';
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

const EXAMPLES = new Set(['projects', 'folders', 'deploy', 'artifact', 'artifact-page']);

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

await openPage(root.addChildren([index]), { client });
