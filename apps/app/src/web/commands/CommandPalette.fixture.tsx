import { QueryClient } from '@tanstack/react-query';
import { createRootRoute, createRoute, Outlet, useRouterState } from '@tanstack/react-router';
import type { AnyRootRoute } from '@tanstack/react-router';
import type { GithubPull } from '@visor/shared/github/github';
import type { Dashboard } from '@visor/shared/home/dashboard';
import { dashboard, generalTicket } from '@visor/shared/home/dashboard.fixture';
import type { JiraIssue } from '@visor/shared/jira/jira-panel';
import { useCommands } from '@visor/ui/commands/registry';
import { setKeybindings } from '@visor/ui/keys/keymap';
import { FileSearch, TextSearch } from 'lucide-react';
import { Button } from 'react-aria-components';

import { DASHBOARD_KEY } from '~/web/data/query-keys';
import { setVimMode } from '~/web/keys/vim-mode.fixture';
import { openPage } from '~/web/testing/page.fixture';
import { LeaderKeys } from '~/web/vim/LeaderKeys';
import { VimKeys } from '~/web/vim/VimKeys.fixture';

import { CommandPalette, openPaletteForTouch } from './CommandPalette';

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

export const commandPaletteClient = () => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });

  client.setQueryData<Dashboard>(DASHBOARD_KEY, commandPaletteDashboard);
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
        standing: 'waiting',
        reviewStanding: 'ready',
      },
    ],
  );

  return client;
};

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
      <Button className="button" onPress={openPaletteForTouch}>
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

export const commandPaletteRoutes = (root: AnyRootRoute) =>
  [
    '/chat',
    '/chat/$key',
    '/work',
    '/work/$key',
    '/jira/$key',
    '/github/$owner/$repo/pull/$number',
    '/settings',
  ].map((path) => createRoute({ getParentRoute: () => root, path }));

if (document.getElementById('root')) {
  setCommandPaletteKeys();

  const rootRoute = createRootRoute({ component: CommandPaletteFixture });

  await openPage(rootRoute.addChildren(commandPaletteRoutes(rootRoute)), {
    route: '/chat',
    client: commandPaletteClient(),
  });
}
