import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import { createRoot } from 'react-dom/client';

import { DASHBOARD_KEY } from '@/web/data/query-keys';
import { dashboard } from '@/web/local-tasks/test-fixtures';
import { PreferencesProvider } from '@/web/preferences/PreferencesProvider';
import { Markdown } from '@/web/shared/markdown/Markdown';
import { MarkdownMore } from '@/web/shared/markdown/markdown-more';

import '@/web/assets/styles/styles.css';
import '@visor/ui/assets/styles/typography.css';
import '@visor/ui/assets/styles/tokens.css';
import '@visor/ui/assets/styles/components.css';

import { commitMarkdown } from './commit-markdown';

const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });

client.setQueryData(DASHBOARD_KEY, dashboard);

// A reply in TEST-431 naming a commit plainly and in backticks, and an id its checkout doesn't have.
const Reply = () => (
  <main id="main-content">
    <MarkdownMore value={commitMarkdown('TEST-431')}>
      <Markdown text="The greeting came in 81458c8, see `81458c8`, not in abcdef0123." />
    </MarkdownMore>
  </main>
);

const router = createRouter({
  routeTree: createRootRoute({ component: Reply }),
  history: createMemoryHistory({ initialEntries: ['/'] }),
});

createRoot(document.getElementById('root')!).render(
  <PreferencesProvider>
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </PreferencesProvider>,
);
