import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from '@tanstack/react-router';
import { type CSSProperties, useState } from 'react';
import { createRoot } from 'react-dom/client';

import { DASHBOARD_KEY } from '@/web/data/query-keys';
import { PreferencesProvider } from '@/web/preferences/PreferencesProvider';

import '@/web/assets/styles/styles.css';
import '@visor/ui/assets/styles/typography.css';
import '@visor/ui/assets/styles/tokens.css';
import '@visor/ui/assets/styles/components.css';
import '@/web/assets/styles/desktop-frame.css';
import type { GithubPull } from '@visor/shared/github';

import { parsePatch } from '@/web/diff/parse-patch';
import { GitModal } from '@/web/git/GitWindow';
import { PullFiles } from '@/web/github/PullFiles';
import { useReviewDraft } from '@/web/shared/review/draft';
import '@/web/github/assets/github.css';
import { Button } from '@visor/ui/controls';

import { dashboard } from '@/web/local-tasks/test-fixtures';

import { ExpandedNavigationProvider, ExpandedRail } from './ExpandedNavigation';
import { Sidebar } from './Sidebar';
import '@/web/terminal/assets/terminal.css';
import { useIsMobile } from '@visor/ui/useIsMobile';

import { setVimMode } from '@/web/keys/vim-preference';
import { setSidebarWidth, useSidebarWidth } from '@/web/preferences/sidebar-widths';
import { DashboardSearchSchema } from '@/web/router/search';
import { DockedSidebar } from '@/web/shell/DockedSidebar';
import { cachedNeedsSources, seedNeeds } from '@/web/tickets/needs-backend.fixture';
import { useVimNavigation } from '@/web/vim/useVimNavigation';
import '@visor/ui/vim/assets/vim.css';
import '../dashboard/assets/mobile.css';
import '../dashboard/assets/focus.css';

const files = parsePatch(
  'diff --git a/example.ts b/example.ts\nindex 1111111..2222222 100644\n--- a/example.ts\n+++ b/example.ts\n@@ -1 +1 @@\n-export const value = 1;\n+export const value = 2;\n',
);

const pull: GithubPull = {
  repository: 'example/storefront',
  number: 1,
  title: 'Sidebar fixture PR',
  url: 'https://github.com/example/storefront/pull/1',
  author: 'owner',
  draft: false,
  state: 'open',
  branch: 'sidebar',
  base: 'main',
  additions: 1,
  deletions: 1,
  review: 'approved',
  mergeable: 'mergeable',
  checks: 'passed',
  labels: [],
  updatedAt: '2026-10-29T12:00:00Z',
  stage: 'approved',
  statusLabel: 'Approved',
};

const client = new QueryClient({ defaultOptions: { queries: { enabled: false, retry: false } } });

client.setQueryData(DASHBOARD_KEY, dashboard);
client.setQueryData(['github', 'pulls'], {
  login: 'owner',
  authored: [pull],
  reviewing: [{ ...pull, repository: 'example/api', number: 2, title: 'Review API fixture' }],
});
// Needs you as the server lists it, handoffs for the pull requests above included.
await seedNeeds(client, cachedNeedsSources(client));
client.setQueryData(['diff', 'local-fixture', 'working'], {
  snapshot: {
    available: true,
    patch: '',
    untracked: [],
    branch: 'sidebar',
    base: 'HEAD',
    capturedAt: '2026-10-29T12:00:00Z',
    scope: 'working',
  },
  files,
});

document.documentElement.setAttribute('data-desktop-frame', '');

const viewport = document.createElement('meta');

viewport.name = 'viewport';
viewport.content = 'width=device-width, initial-scale=1';
document.head.append(viewport);

// A test turns Vim on for the moves between the expanded view's panes.
Object.assign(window, { setVimMode });

const Fixture = () => {
  useVimNavigation();

  const width = useSidebarWidth('navigation');
  const mobile = useIsMobile();
  const [diff, setDiff] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [terminal, setTerminal] = useState(false);
  const [zen, setZen] = useState(false);
  const review = useReviewDraft('fixture-pr');
  const query = useQuery({ queryKey: ['fixture-files'], queryFn: () => files, initialData: files });

  return (
    <ExpandedNavigationProvider enabled={!mobile} rail={!zen && !mobile}>
      <div
        className={`app-shell${zen ? ' zen-mode' : ''}`}
        style={{ '--navigation-width': `${width}px` } as CSSProperties}
        data-app-shell
      >
        <DockedSidebar>
          <Sidebar dashboard={dashboard} selected="" onSelect={() => {}} />
        </DockedSidebar>
        <main style={{ flex: 1, minWidth: 0 }}>
          <Button onPress={() => setSidebarWidth('navigation', 360)}>Custom width</Button>
          <Button onPress={() => setExpanded(true)}>Expand PR files</Button>
          <Button onPress={() => setZen(!zen)}>Conversation zen</Button>
          <Button aria-label="Git" onPress={() => setDiff(true)}>
            Git
          </Button>
          <GitModal ticketKey="local-fixture" isOpen={diff} onOpenChange={setDiff} />
          <PullFiles
            query={query}
            review={review}
            onResolve={() => undefined}
            threads={[]}
            pull={{
              repository: 'fixture/screenshots',
              number: 1,
              url: 'https://github.com/fixture/screenshots/pull/1',
            }}
            expanded={expanded}
            onNavigate={() => setExpanded(false)}
            toolbar={
              <>
                <Button onPress={() => setExpanded(false)}>Restore PR</Button>
                <Button onPress={() => setTerminal(true)}>Full screen terminal</Button>
              </>
            }
          />
          {/* No PTY: only the fullscreen terminal shell participates in the rail stack. */}
          {terminal && (
            <section className="terminal-panel" data-full aria-label="Terminal">
              <ExpandedRail onNavigate={() => setTerminal(false)} />
              <div className="expanded-view-content">
                <Button onPress={() => setTerminal(false)}>Restore terminal</Button>
              </div>
            </section>
          )}
          <Outlet />
        </main>
      </div>
    </ExpandedNavigationProvider>
  );
};

const root = createRootRoute({ validateSearch: DashboardSearchSchema, component: Fixture });

const routes = [
  '/development',
  '/github',
  '/github/$owner/$repo/pull/$number',
  '/chat',
  '/code',
  '/settings',
].map((path) =>
  createRoute({
    getParentRoute: () => root,
    path,
    component: () => <p id="destination">Navigation destination</p>,
  }),
);

const router = createRouter({
  routeTree: root.addChildren(routes),
  history: createMemoryHistory({ initialEntries: ['/github/example/storefront/pull/1'] }),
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
