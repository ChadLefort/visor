import { QueryClient } from '@tanstack/react-query';
import { createRootRoute, createRoute, Outlet } from '@tanstack/react-router';

import { setVimMode } from '~/web/keys/vim-mode.fixture';
import { settingsOptions } from '~/web/settings/data';
import { openPage } from '~/web/testing/page.fixture';
import { useVimNavigation } from '~/web/vim/useVimNavigation';

import { JiraView } from './JiraView';
import { JiraSearchSchema } from './search';

const client = new QueryClient({
  defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false, staleTime: Infinity } },
});

const Root = () => {
  useVimNavigation();

  return <Outlet />;
};

if (new URLSearchParams(location.search).has('vim')) setVimMode(true);

if (new URLSearchParams(location.search).has('mapping')) await import('./WorkflowMapping');

const root = createRootRoute({ component: Root });
const workspace = createRoute({ getParentRoute: () => root, id: '_workspace' });

await client.query(settingsOptions);

await openPage(
  root.addChildren([
    workspace.addChildren([
      createRoute({
        getParentRoute: () => workspace,
        path: '/jira/',
        validateSearch: JiraSearchSchema,
        component: () => (
          <main id="main-content">
            <JiraView />
          </main>
        ),
      }),
    ]),
  ]),
  { route: '/jira/', client },
);
