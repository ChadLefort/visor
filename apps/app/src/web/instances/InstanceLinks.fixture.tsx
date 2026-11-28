import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
  useLocation,
} from '@tanstack/react-router';
import { createRoot } from 'react-dom/client';

import { fakeDesktopBridge } from '~/desktop/bridge.fixture';
import { PreferencesProvider } from '~/web/preferences/PreferencesProvider';
import { SETTINGS_KEY } from '~/web/settings/data';
import { settingsFixture } from '~/web/settings/fixtures.test-utils';
import { Markdown } from '~/web/shared/markdown/Markdown';

import '~/web/assets/styles/styles.css';
import '@visor/ui/assets/styles/tokens.css';
import '@visor/ui/assets/styles/components.css';

import { InstanceFrame } from './InstanceFrame';
import { InstanceLinks } from './InstanceLinks';

const params = new URL(location.href).searchParams;
const remote = params.get('remote') ?? '';
const viewport = document.createElement('meta');

viewport.name = 'viewport';
viewport.content = 'width=device-width, initial-scale=1';
document.head.append(viewport);

// The desktop window loads another instance in its place; a phone shows it in its frame, in the
// installed app and in a browser tab alike.
if (params.has('desktop'))
  window.visorDesktop = fakeDesktopBridge({
    instances: [
      { name: 'Mac', url: location.origin },
      { name: 'Studio', url: remote },
    ],
    switchInstance: (url, page) => {
      document.querySelector('output')?.replaceChildren(`${url}${page ?? '/'}`);
    },
  });
else if (params.has('installed')) {
  const matchMedia = window.matchMedia.bind(window);

  window.matchMedia = (query) =>
    query === '(display-mode: standalone)'
      ? ({ ...matchMedia(query), matches: true } as MediaQueryList)
      : matchMedia(query);
}

const client = new QueryClient({
  defaultOptions: { queries: { retry: false, staleTime: Infinity } },
});

client.setQueryData(SETTINGS_KEY, {
  ...settingsFixture,
  settings: { ...settingsFixture.settings, instances: [{ name: 'Studio', url: remote }] },
});

const REPORT = `Studio picks the Away Carry-On.

[Open it on Studio](${remote}/chat/chat-bags)

[The bag's maker](https://bags.example.com/carry-on)`;

const Report = () => (
  <>
    <main>
      <p>At {useLocation().pathname}</p>
      <Markdown text={REPORT} />
      <output />
    </main>
    <InstanceFrame />
  </>
);

const root = createRootRoute();
const index = createRoute({ getParentRoute: () => root, path: '/', component: Report });
const chat = createRoute({ getParentRoute: () => root, path: '/chat/$key', component: Report });

const router = createRouter({
  routeTree: root.addChildren([index, chat]),
  history: createMemoryHistory({ initialEntries: ['/'] }),
});

await router.load();

createRoot(document.getElementById('root') ?? document.body).render(
  <PreferencesProvider>
    <QueryClientProvider client={client}>
      <InstanceLinks>
        <RouterProvider router={router} />
      </InstanceLinks>
    </QueryClientProvider>
  </PreferencesProvider>,
);
