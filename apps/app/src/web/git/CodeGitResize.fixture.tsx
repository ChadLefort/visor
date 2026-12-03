import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import { createRoot } from 'react-dom/client';

import { PreferencesProvider } from '~/web/preferences/PreferencesProvider';
import { useSidebarWidth } from '~/web/preferences/sidebar-widths';

import '~/web/assets/styles/styles.css';
import '@visor/ui/assets/styles/typography.css';
import '@visor/ui/assets/styles/tokens.css';
import '@visor/ui/assets/styles/components.css';

import { CodeGitPanel } from './CodeGit';

const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });

const ChatWidth = () => <output aria-label="Chat panel width">{useSidebarWidth('details')}</output>;

const Code = () => (
  <main id="main-content" style={{ display: 'flex', height: '100dvh' }}>
    <section aria-label="File" style={{ flex: 1, minWidth: 0 }}>
      <ChatWidth />
    </section>
    <CodeGitPanel directory="/repo" tab="changes" onTab={() => {}} onOpen={() => {}} />
  </main>
);

const router = createRouter({
  routeTree: createRootRoute({ component: Code }),
  history: createMemoryHistory({ initialEntries: ['/'] }),
});

createRoot(document.getElementById('root')!).render(
  <PreferencesProvider>
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </PreferencesProvider>,
);
