import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import type { Ticket } from '@visor/shared/types';
import { ContextMenuProvider } from '@visor/ui/context-menu/ContextMenu';
import { createRoot } from 'react-dom/client';

import { setVimMode } from '~/web/keys/vim-preference';
import { generalTicket } from '~/web/local-tasks/test-fixtures';
import { PreferencesProvider } from '~/web/preferences/PreferencesProvider';
import { RunHeader } from '~/web/runs/RunHeader';
import { useVimNavigation } from '~/web/vim/useVimNavigation';

import '~/web/assets/styles/styles.css';
import '@visor/ui/assets/styles/typography.css';
import '@visor/ui/assets/styles/tokens.css';
import '@visor/ui/assets/styles/components.css';

const CHAT_KEY = 'chat-12345678-1234-4234-8234-123456789abc';
const CHAT_PULL = 'https://github.com/acme/bookshop/pull/1329';

const chat: Ticket = {
  ...generalTicket,
  key: CHAT_KEY,
  kind: 'chat',
  summary: 'Update the settings page for the new layout',
  repository: '/repos/bookshop',
  linkedTicket: { key: 'PROJ-5334' },
  pullRequest: { number: 1329, url: CHAT_PULL },
  pullRequests: [{ number: 1329, url: CHAT_PULL }],
};

const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });

// `?vim` turns on Vim navigation, mounted as the app's root mounts it.
if (new URLSearchParams(location.search).has('vim')) setVimMode(true);

const Fixture = () => {
  useVimNavigation();

  return (
    <main id="main-content">
      <RunHeader ticket={chat} />
      <p>Rebased onto main and pushed the empty-state fix.</p>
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
        <ContextMenuProvider>
          <RouterProvider router={router} />
        </ContextMenuProvider>
      </QueryClientProvider>
    </PreferencesProvider>,
  );
