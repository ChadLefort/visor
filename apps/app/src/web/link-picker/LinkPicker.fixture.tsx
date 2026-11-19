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
import { type Linked, linkedValue, type LinkOffer } from './offer';
import type { LinkChoice } from './useLinkSearch';

import '@/web/assets/styles/styles.css';
import '@visor/ui/assets/styles/typography.css';
import '@visor/ui/assets/styles/tokens.css';
import '@visor/ui/assets/styles/components.css';

/**
 * A todo's Link menu: tickets without pull requests, events, projects and a typed web link, or with
 * `?pulls`, tickets, pull requests and a web link. What's linked shows in the `output`.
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
  const [linked, setLinked] = useState<Linked>({ project: ['/repos/site'] });

  // A todo holds one ticket and one project, which a new pick replaces.
  const toggle = (choice: LinkChoice, set: boolean) => {
    const value = linkedValue(choice);
    const one = choice.kind === 'ticket' || choice.kind === 'project';
    const others = one ? [] : (linked[choice.kind] ?? []).filter((item) => item !== value);

    setLinked({ ...linked, [choice.kind]: set ? [...others, value] : others });
  };

  useVimNavigation();

  return (
    <main id="main-content">
      <header>
        <h1>Fix the login redirect loop</h1>
        <LinkPicker
          offer={OFFER}
          linked={linked}
          onLink={(choice) => toggle(choice, true)}
          onUnlink={(choice) => toggle(choice, false)}
          single={['ticket', 'project']}
          className="chip"
          placement="bottom start"
        />
      </header>
      <output>{JSON.stringify(linked)}</output>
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
