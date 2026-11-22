import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  type AnyRootRoute,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
  useRouterState,
} from '@tanstack/react-router';
import { FileSearch, TextSearch } from 'lucide-react';
import { createRoot } from 'react-dom/client';

import { DASHBOARD_KEY } from '@/web/data/query-keys';
import { PreferencesProvider } from '@/web/preferences/PreferencesProvider';

import '@/web/assets/styles/styles.css';
import '@visor/ui/assets/styles/typography.css';
import '@visor/ui/assets/styles/tokens.css';
import '@visor/ui/assets/styles/components.css';

import type { Dashboard } from '@visor/shared/dashboard';
import type { GithubPull } from '@visor/shared/github';
import type { JiraIssue } from '@visor/shared/jira-panel';
import { useCommands } from '@visor/ui/commands/registry';
import { Button } from '@visor/ui/controls';
import { setKeybindings } from '@visor/ui/keys/keymap';

import { setVimMode } from '@/web/keys/vim-preference';
import { dashboard, generalTicket } from '@/web/local-tasks/test-fixtures';
import { LeaderKeys } from '@/web/vim/LeaderKeys';
import { VimKeys } from '@/web/vim/VimKeys.fixture';

import { CommandPalette, openCommandPalette } from './CommandPalette';

/** Vim on, with the owner's keys the palette shows and navigates by. */
export const setCommandPaletteKeys = () => {
  setVimMode(true);
  setKeybindings({
    'app.find-files': ['Alt+f'],
    'picker.next': ['Ctrl+l'],
    'picker.previous': ['Ctrl+h'],
    'leader.keys': ['Space h'],
  });
};

export const commandPaletteDashboard: Dashboard = {
  ...dashboard,
  jira: { ...dashboard.jira, panel: true },
  tickets: [{ ...generalTicket, key: 'PI-42', summary: 'Repair the palette' }],
  chats: Array.from({ length: 8 }, (_, index) => ({
    ...generalTicket,
    kind: 'chat',
    key: `chat-${index}`,
    summary: `Conversation ${index}`,
    updatedAt: `2026-01-0${index + 1}T00:00:00.000Z`,
  })),
  projects: [{ path: '/workspace/pi', name: 'Visor project' }],
};

/** A client holding the dashboard and what Jira and GitHub answer, which never goes stale. */
export const commandPaletteClient = () => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });

  client.setQueryData<Dashboard>(DASHBOARD_KEY, commandPaletteDashboard);
  // What Jira and GitHub answer for "palette": neither result's row says the word.
  client.setQueryData<JiraIssue[]>(
    ['jira', 'search', 'palette'],
    [
      {
        key: 'PROJ-77',
        summary: 'Find work from anywhere',
        status: 'In Progress',
        type: 'Story',
        priority: 'Medium',
        updated: '2026-11-01T00:00:00.000Z',
      },
    ],
  );

  client.setQueryData<GithubPull[]>(
    ['github', 'search', 'palette'],
    [
      {
        repository: 'example/site',
        number: 12,
        title: 'Search chips',
        url: 'https://github.com/example/site/pull/12',
        author: 'owner',
        draft: false,
        state: 'open',
        branch: 'search-chips',
        base: 'main',
        additions: 1,
        deletions: 0,
        review: 'none',
        mergeable: 'mergeable',
        checks: 'passed',
        labels: [],
        updatedAt: '2026-11-01T00:00:00.000Z',
        stage: 'review',
        statusLabel: 'Open',
      },
    ],
  );

  return client;
};

/** The palette beside a button that opens it and the path it went to. */
export const CommandPaletteFixture = () => {
  const location = useRouterState({ select: (state) => state.location });

  useCommands([
    {
      id: 'fixture.find-files',
      label: 'Find files',
      icon: FileSearch,
      keys: 'app.find-files',
      run: () => {
        document.body.dataset.action = 'find-files';
      },
    },
    {
      id: 'fixture.search-code',
      label: 'Search code',
      icon: TextSearch,
      keys: 'app.search-code',
      run: () => {
        document.body.dataset.action = 'search-code';
      },
    },
  ]);

  return (
    <main>
      <Button className="button" onPress={openCommandPalette}>
        Open palette
      </Button>
      <output>{location.pathname + location.searchStr}</output>
      <Outlet />
      <CommandPalette />
      <LeaderKeys />
      <VimKeys />
    </main>
  );
};

/** The pages the palette's results open. */
export const commandPaletteRoutes = (root: AnyRootRoute) =>
  [
    '/chat',
    '/chat/$key',
    '/projects',
    '/projects/$key',
    '/development',
    '/development/$key',
    '/jira/$key',
    '/github/$owner/$repo/pull/$number',
    '/settings',
  ].map((path) => createRoute({ getParentRoute: () => root, path }));

const element = document.getElementById('root');

if (element) {
  setCommandPaletteKeys();

  const rootRoute = createRootRoute({ component: CommandPaletteFixture });

  const router = createRouter({
    routeTree: rootRoute.addChildren(commandPaletteRoutes(rootRoute)),
    history: createMemoryHistory({ initialEntries: ['/chat'] }),
  });

  createRoot(element).render(
    <PreferencesProvider>
      <QueryClientProvider client={commandPaletteClient()}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </PreferencesProvider>,
  );
}
