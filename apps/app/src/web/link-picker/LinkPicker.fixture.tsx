import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import { useState } from 'react';
import { createRoot } from 'react-dom/client';

import { DASHBOARD_KEY } from '@/web/data/query-keys';
import { setVimMode } from '@/web/keys/vim-preference';
import { dashboard } from '@/web/local-tasks/test-fixtures';
import { PreferencesProvider } from '@/web/preferences/PreferencesProvider';
import { useVimNavigation } from '@/web/vim/useVimNavigation';

import { LinkPicker } from './LinkPicker';
import type { LinkOffer } from './offer';
import type { LinkChoice } from './useLinkSearch';

import '@/web/assets/styles/styles.css';
import '@visor/ui/assets/styles/typography.css';
import '@visor/ui/assets/styles/tokens.css';
import '@visor/ui/assets/styles/components.css';

/**
 * A to-do's Link menu: tickets without pull requests, events, projects and a typed web link, or with
 * `?pulls`, tickets, pull requests and a web link.
 */
const OFFER: LinkOffer = new URLSearchParams(location.search).has('pulls')
  ? { work: true, web: true }
  : { work: true, pulls: false, events: true, projects: true, web: true };

const client = new QueryClient({
  defaultOptions: { queries: { retry: false, staleTime: Infinity } },
});

client.setQueryData(DASHBOARD_KEY, {
  ...dashboard,
  projects: [
    { path: '/repos/visor', name: 'visor', icon: 'code' },
    { path: '/repos/site', name: 'site', icon: 'globe' },
  ],
});

// `?vim` turns on Vim navigation, mounted as the app's root mounts it.
if (new URLSearchParams(location.search).has('vim')) setVimMode(true);

const Fixture = () => {
  const [chosen, setChosen] = useState<LinkChoice[]>([]);

  useVimNavigation();

  return (
    <main id="main-content">
      <header>
        <h1>Fix the login redirect loop</h1>
        <LinkPicker
          offer={OFFER}
          linked={{ project: ['/repos/site'] }}
          onLink={(choice) => setChosen((list) => [...list, choice])}
          className="chip"
          placement="bottom start"
        />
      </header>
      <output>{JSON.stringify(chosen)}</output>
    </main>
  );
};

const root = createRootRoute({ component: Fixture });

const router = createRouter({
  routeTree: root,
  history: createMemoryHistory({ initialEntries: ['/'] }),
});

await router.load();

const element = document.getElementById('root');

if (element)
  createRoot(element).render(
    <PreferencesProvider>
      <QueryClientProvider client={client}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </PreferencesProvider>,
  );
