import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from '@tanstack/react-router';
import { useState } from 'react';
import type { CSSProperties } from 'react';
import { createRoot } from 'react-dom/client';

import { DASHBOARD_KEY } from '~/web/data/query-keys';
import { PreferencesProvider } from '~/web/preferences/PreferencesProvider';

import '~/web/assets/styles/styles.css';
import '@visor/ui/assets/styles/typography.css';
import '@visor/ui/assets/styles/tokens.css';
import '@visor/ui/assets/styles/components.css';
import '~/web/assets/styles/desktop-frame.css';
import { artifactPath } from '@visor/shared/chats/artifacts';
import type { ArtifactSummary } from '@visor/shared/chats/artifacts';
import type { GithubPull } from '@visor/shared/github/github';

import { ArtifactViewer } from '~/web/artifacts/ArtifactViewer';
import { ToolFullScreen } from '~/web/conversation/tools/ToolFullScreen';
import { parsePatch } from '~/web/diff/parse-patch';
import { GitModal } from '~/web/git/GitWindow';
import { PullFiles } from '~/web/github/PullFiles';
import { useReviewDraft } from '~/web/shared/review/draft';
import '~/web/github/assets/github.css';
import { dashboard } from '@visor/shared/home/dashboard.fixture';
import { Button } from 'react-aria-components';

import { ExpandedNavigationProvider, ExpandedRail } from './ExpandedNavigation';
import { Sidebar } from './Sidebar';
import '~/web/terminal/assets/terminal.css';
import { useIsMobile } from '@visor/ui/responsive/useIsMobile';

import { setVimMode } from '~/web/keys/vim-mode.fixture';
import { setSidebarWidth, useSidebarWidth } from '~/web/preferences/sidebar-widths';
import { DashboardSearchSchema } from '~/web/router/search';
import { DockedSidebar } from '~/web/shell/DockedSidebar';
import { cachedNeedsSources, seedNeeds } from '~/web/tickets/needs-backend.fixture';
import { useVimNavigation } from '~/web/vim/useVimNavigation';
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
  standing: 'ready',
  reviewStanding: 'ready',
};

const client = new QueryClient({ defaultOptions: { queries: { enabled: false, retry: false } } });

client.setQueryData(DASHBOARD_KEY, dashboard);
client.setQueryData(['github', 'pulls'], {
  login: 'owner',
  authored: [pull],
  reviewing: [{ ...pull, repository: 'example/api', number: 2, title: 'Review API fixture' }],
});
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
client.setQueryData(
  ['artifact', artifactPath('local-fixture', 'trip-prep', 1)],
  '# Trip prep\n\nReady to read.',
);
client.setQueryData(
  ['artifact', artifactPath('local-fixture', 'playbook', 1)],
  '# Playbook\n\nSecond document.',
);

document.documentElement.setAttribute('data-desktop-frame', '');

const viewport = document.createElement('meta');

viewport.name = 'viewport';
viewport.content = 'width=device-width, initial-scale=1';
document.head.append(viewport);

Object.assign(window, { setVimMode });

const ARTIFACTS: ArtifactSummary[] = [
  {
    id: 'trip-prep',
    title: 'Trip prep',
    kind: 'markdown',
    versions: [1],
    updatedAt: '2026-10-29T12:00:00Z',
    bytes: 120,
  },
  {
    id: 'playbook',
    title: 'Playbook',
    kind: 'markdown',
    versions: [1],
    updatedAt: '2026-10-29T12:00:00Z',
    bytes: 120,
  },
];

const FILES_KEY = ['fixture-files'] as const;

const Fixture = () => {
  useVimNavigation();

  const width = useSidebarWidth('navigation');
  const mobile = useIsMobile();
  const [diff, setDiff] = useState(false);
  const [artifacts, setArtifacts] = useState<ArtifactSummary[]>();
  const [selectedArtifact, setSelectedArtifact] = useState<{ id: string; version?: number }>();
  const [expanded, setExpanded] = useState(false);
  const [terminal, setTerminal] = useState(false);
  const [zen, setZen] = useState(false);
  const review = useReviewDraft('fixture-pr');
  const query = useQuery({ queryKey: FILES_KEY, queryFn: () => files, initialData: files });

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
          <Button
            onPress={() => {
              setArtifacts(ARTIFACTS);
              setSelectedArtifact({ id: 'trip-prep' });
            }}
          >
            Open artifacts
          </Button>
          <Button
            onPress={() => {
              setArtifacts(ARTIFACTS.slice(0, 1));
              setSelectedArtifact({ id: 'trip-prep' });
            }}
          >
            Open one artifact
          </Button>
          <GitModal ticketKey="local-fixture" isOpen={diff} onOpenChange={setDiff} />
          <ArtifactViewer
            ticketKey="local-fixture"
            artifacts={artifacts ?? []}
            selected={selectedArtifact}
            onSelect={setSelectedArtifact}
            onClose={() => setSelectedArtifact(undefined)}
          />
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
          <Outlet />
        </main>
        {terminal && (
          <section className="terminal-panel" data-full aria-label="Terminal">
            <ExpandedRail onNavigate={() => setTerminal(false)} />
            <div className="expanded-view-content">
              <Button onPress={() => setTerminal(false)}>Restore terminal</Button>
              <ToolFullScreen label="Read" subject="package.json">
                <pre>Tool output</pre>
              </ToolFullScreen>
            </div>
          </section>
        )}
      </div>
    </ExpandedNavigationProvider>
  );
};

const root = createRootRoute({ validateSearch: DashboardSearchSchema, component: Fixture });

const routes = [
  '/work',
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

if (element) {
  createRoot(element).render(
    <PreferencesProvider>
      <QueryClientProvider client={client}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </PreferencesProvider>,
  );
}
