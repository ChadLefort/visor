import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
  useRouter,
  useRouterState,
} from '@tanstack/react-router';
import type { AnyRootRoute } from '@tanstack/react-router';
import { BUILT_IN_THEMES } from '@visor/shared/appearance/themes';
import type { GithubPull, GithubRun } from '@visor/shared/github/github';
import { withStanding } from '@visor/shared/github/github-stage';
import type { JiraIssue } from '@visor/shared/jira/jira-panel';
import { runShortcut } from '@visor/ui/commands/registry';
import { Button } from '@visor/ui/controls/controls';
import { themeCss } from '@visor/ui/themes/css';
import { createRoot } from 'react-dom/client';

import { DASHBOARD_KEY } from '~/web/data/query-keys';
import { PreferencesProvider } from '~/web/preferences/PreferencesProvider';

import '~/web/assets/styles/styles.css';
import '@visor/ui/assets/styles/typography.css';
import '@visor/ui/assets/styles/tokens.css';
import '@visor/ui/assets/styles/components.css';
import { GithubSearchSchema } from '~/web/github/filters';
import { GithubView } from '~/web/github/GithubView';
import { everyPullOptions } from '~/web/github/queries';
import { JiraView } from '~/web/jira/JiraView';
import { boardIssuesOptions, boardSubtasksOptions } from '~/web/jira/queries';
import { JiraSearchSchema } from '~/web/jira/search';
import { dashboard } from '~/web/local-tasks/test-fixtures';

const issues: JiraIssue[] = [
  {
    key: 'PROJ-1',
    summary: 'Repair dialog',
    status: 'In Progress',
    type: 'Bug',
    priority: 'Medium',
    updated: '2026-11-01T12:00:00Z',
    mine: true,
    assignee: { accountId: 'owner', name: 'Owner' },
  },
  {
    key: 'PROJ-2',
    summary: 'Repair keyboard',
    status: 'In Review',
    type: 'Story',
    priority: 'Medium',
    updated: '2026-11-01T12:00:00Z',
  },
];

const pull: GithubPull = {
  repository: 'example/site',
  number: 1,
  title: 'Repair dialog',
  url: 'https://github.com/example/site/pull/1',
  author: 'owner',
  draft: false,
  state: 'open',
  branch: 'dialog',
  base: 'main',
  additions: 1,
  deletions: 0,
  review: 'approved',
  mergeable: 'mergeable',
  checks: 'passed',
  labels: [{ name: 'bug', color: 'ff0000', description: '' }],
  updatedAt: '2026-11-01T12:00:00Z',
  stage: 'approved',
  statusLabel: 'Approved',
  standing: 'ready',
  reviewStanding: 'ready',
};

const pulls: GithubPull[] = [
  pull,
  withStanding({
    ...pull,
    number: 2,
    title: 'Repair keyboard',
    branch: 'keyboard',
    repository: 'example/other',
    review: 'changes',
    labels: [],
  }),
];

const runs: GithubRun[] = [
  {
    repository: 'example/site',
    id: 1,
    title: 'Repair dialog',
    workflow: 'CI',
    branch: 'dialog',
    event: 'push',
    state: 'passed',
    url: 'https://github.com/example/site/actions/runs/1',
    createdAt: '2026-11-01T12:00:00Z',
  },
];

export const pageSearchClient = (stack?: string | null) => {
  const client = new QueryClient({ defaultOptions: { queries: { enabled: false, retry: false } } });
  const shown = [...pulls];

  if (stack) {
    shown.push(
      ...[1, 2].map((position) =>
        withStanding({
          ...pull,
          number: position + 10,
          url: `https://github.com/example/site/pull/${position + 10}`,
          title: `Stack part ${position}`,
          stack: { number: 7, position, size: 2 },
          ...(stack === 'attention' && position === 1 ? { checks: 'failed' as const } : {}),
        }),
      ),
    );
  }

  client.setQueryData(DASHBOARD_KEY, dashboard);
  client.setQueryData(['tools'], { gh: true, cli: [], sandbox: false });
  client.setQueryData([...boardIssuesOptions().queryKey], issues);
  client.setQueryData([...boardSubtasksOptions().queryKey], []);
  client.setQueryData(['jira', 'search', 'dialog'], issues);
  client.setQueryData(['jira', 'search', 'keyboard'], issues);
  client.setQueryData(['github', 'pulls'], { login: 'owner', authored: shown, reviewing: shown });
  client.setQueryData(everyPullOptions('open').queryKey, shown);
  client.setQueryData(['github', 'runs'], runs);

  return client;
};

export const PageSearchFixture = () => {
  const location = useRouterState({ select: (state) => state.location });
  const router = useRouter();

  return (
    <>
      <Outlet />
      <output data-route>{JSON.stringify(location.search)}</output>
      <Button preventFocusOnPress data-navigation="back" onPress={() => router.history.back()}>
        Back
      </Button>
      <Button
        preventFocusOnPress
        data-navigation="forward"
        onPress={() => router.history.forward()}
      >
        Forward
      </Button>
      <Button
        preventFocusOnPress
        data-navigation="dialog"
        onPress={() => {
          void router.navigate({
            to: '/jira',
            search: (previous) => ({
              ...previous,
              tab: 'search',
              search: 'dialog',
              status: 'In Progress',
            }),
          });
        }}
      >
        Open saved dialog search
      </Button>
      <Button
        preventFocusOnPress
        data-navigation="keyboard"
        onPress={() => {
          void router.navigate({
            to: '/jira',
            search: (previous) => ({
              ...previous,
              tab: 'search',
              search: 'keyboard',
              status: 'In Review',
            }),
          });
        }}
      >
        Open saved keyboard search
      </Button>
    </>
  );
};

export const pageSearchRoutes = (root: AnyRootRoute) => {
  const workspace = createRoute({ getParentRoute: () => root, id: '_workspace' });

  const jira = createRoute({
    getParentRoute: () => workspace,
    path: '/jira/',
    validateSearch: JiraSearchSchema,
    component: JiraView,
  });

  const github = createRoute({
    getParentRoute: () => workspace,
    path: '/github/',
    validateSearch: GithubSearchSchema,
    component: GithubView,
  });

  return [workspace.addChildren([jira, github])];
};

const element = document.getElementById('root');

if (element) {
  const fixtureParams = new URLSearchParams(location.search);
  const viewport = document.createElement('meta');

  viewport.name = 'viewport';
  viewport.content = 'width=device-width, initial-scale=1';
  document.head.append(viewport);
  document.addEventListener('keydown', (event) => {
    if (runShortcut(event)) event.preventDefault();
  });

  const theme = fixtureParams.has('stack')
    ? BUILT_IN_THEMES.find((theme) => theme.scheme === fixtureParams.get('theme'))
    : undefined;

  if (theme) {
    const style = document.createElement('style');

    style.textContent = themeCss(theme);
    document.head.append(style);
  }

  const root = createRootRoute({ component: PageSearchFixture });

  const router = createRouter({
    routeTree: root.addChildren(pageSearchRoutes(root)),
    history: createMemoryHistory({ initialEntries: [fixtureParams.get('route') ?? '/jira/'] }),
  });

  await router.load();

  createRoot(element).render(
    <PreferencesProvider>
      <QueryClientProvider client={pageSearchClient(fixtureParams.get('stack'))}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </PreferencesProvider>,
  );
}
