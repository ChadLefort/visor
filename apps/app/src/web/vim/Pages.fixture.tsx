import { QueryClient } from '@tanstack/react-query';
import { createRootRoute, createRoute, Outlet } from '@tanstack/react-router';
import { dashboard } from '@visor/shared/home/dashboard.fixture';
import { useState } from 'react';
import { Button } from 'react-aria-components';

import { DEMO_JIRA_BOARD } from '~/demo/jira-boards';
import { BotLayout } from '~/web/bot/BotLayout';
import { ProjectsHome } from '~/web/chats/projects/ProjectsHome';
import { CronsView } from '~/web/crons/CronsView';
import { DASHBOARD_KEY } from '~/web/data/query-keys';
import { PullPage } from '~/web/github/PullPage';
import { IssuePage } from '~/web/jira/IssuePage';
import { JiraView } from '~/web/jira/JiraView';
import { JiraSearchSchema } from '~/web/jira/search';
import { setVimMode } from '~/web/keys/vim-mode.fixture';
import { PageBarSlot } from '~/web/panels/page-bar-slot';
import { SETTINGS_KEY } from '~/web/settings/data';
import { settingsFixture } from '~/web/settings/fixtures.test-utils';
import { openPage } from '~/web/testing/page.fixture';

import { LeaderKeys } from './LeaderKeys';
import { useVimNavigation } from './useVimNavigation';

setVimMode(true);

const client = new QueryClient({
  defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false, staleTime: Infinity } },
});

client.setQueryData(DASHBOARD_KEY, { ...dashboard, crons: [] });
client.setQueryData(SETTINGS_KEY, {
  ...settingsFixture,
  settings: { ...settingsFixture.settings, jiraBoard: DEMO_JIRA_BOARD },
});

const search = new URLSearchParams(location.search);
const inTopRow = search.has('topRow');

const Frame = () => {
  const [pageBar, setPageBar] = useState<HTMLElement | null>(null);

  useVimNavigation();

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100vh' }}>
      <LeaderKeys />
      <header className="topbar" data-vim-pane data-vim-controls>
        {inTopRow && <div ref={setPageBar} className="topbar-page" />}
        <Button id="topbar-button">Top bar</Button>
      </header>
      <main id="main-content" tabIndex={-1} style={{ flex: 1, minHeight: 0, overflow: 'auto' }}>
        <PageBarSlot value={pageBar}>
          <Outlet />
        </PageBarSlot>
      </main>
    </div>
  );
};

const root = createRootRoute({ component: Frame });
const workspace = createRoute({ getParentRoute: () => root, id: '_workspace' });

const bot = createRoute({ getParentRoute: () => workspace, path: '/bot', component: BotLayout });

const routes = [
  createRoute({
    getParentRoute: () => workspace,
    path: '/jira/',
    validateSearch: JiraSearchSchema,
    component: JiraView,
  }),
  createRoute({ getParentRoute: () => workspace, path: '/jira/$key', component: IssuePage }),
  createRoute({
    getParentRoute: () => workspace,
    path: '/github/$owner/$repo/pull/$number',
    component: PullPage,
  }),
  bot.addChildren([
    createRoute({ getParentRoute: () => bot, path: '/crons', component: CronsView }),
  ]),
  createRoute({
    getParentRoute: () => workspace,
    path: '/work',
    component: () => (
      <ProjectsHome
        dashboard={{
          ...dashboard,
          projects: [
            { path: '/work/site', name: 'Site' },
            { path: '/work/app', name: 'App' },
          ],
        }}
        onSelect={() => undefined}
      />
    ),
  }),
];

const router = await openPage(root.addChildren([workspace.addChildren(routes)]), {
  route: search.get('route') ?? '/jira/',
  client,
});

Object.assign(window, { pagesRouter: router });
