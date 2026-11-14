import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import { Toasts } from '@visor/ui/Toasts';
import { createRoot } from 'react-dom/client';

import { DASHBOARD_KEY } from '@/web/data/query-keys';
import { PreferencesProvider } from '@/web/preferences/PreferencesProvider';

import '@/web/assets/styles/styles.css';
import '@visor/ui/assets/styles/typography.css';
import '@visor/ui/assets/styles/tokens.css';
import '@visor/ui/assets/styles/components.css';
import '@visor/ui/assets/styles/motion.css';
import { PullLabels } from '@/web/github/PullLabels';
import { pullOptions } from '@/web/github/queries';
import { Reviewers } from '@/web/github/Reviewers';
import { DashboardSearchSchema } from '@/web/router/search';
import '@/web/github/assets/github.css';
import { AssigneePicker, StatusMenu } from '@/web/jira/IssueControls';
import { issueOptions } from '@/web/jira/queries';
import '@/web/jira/assets/jira.css';

import { data, installChoiceMenuFetch, issue } from './choice-menu-data.fixture';
import { LinkedItems } from './LinkedItems';
import './assets/panels.css';

const viewport = document.createElement('meta');

viewport.name = 'viewport';
viewport.content = 'width=device-width, initial-scale=1';
document.head.append(viewport);
installChoiceMenuFetch();

const client = new QueryClient({
  defaultOptions: { queries: { retry: false, staleTime: Infinity }, mutations: { retry: false } },
});

// Copies, so what the fixture's backend changes shows only once the page reads it again.
client.setQueryData(DASHBOARD_KEY, structuredClone(data));
client.setQueryData(issueOptions(issue.key).queryKey, structuredClone(issue));

// The status and assignee read from the issue, so a change shows as the issue page shows it.
const FixtureIssue = () => {
  const read = useQuery(issueOptions(issue.key)).data ?? issue;

  return (
    <>
      <StatusMenu issue={read} />
      <AssigneePicker issue={read} />
    </>
  );
};

// The reviewers and labels read from the pull request, so a change shows as the page shows it.
const FixturePull = () => {
  const pull = useQuery(pullOptions('owner/repository', 1));

  return (
    <>
      <Reviewers
        repository="owner/repository"
        number={1}
        reviewers={pull.data?.reviewers ?? []}
        review="none"
        author="author"
        open
      />
      <PullLabels
        repository="owner/repository"
        number={1}
        labels={pull.data?.pull.labels ?? []}
        editable
      />
    </>
  );
};

const Fixture = () => (
  <main>
    <FixtureIssue />
    <FixturePull />
    <LinkedItems
      target={{ kind: 'pull', url: 'https://example.test/pull/1', repository: 'owner/repository' }}
    />
    <LinkedItems target={{ kind: 'ticket', key: 'DEMO-1', summary: 'Issue' }} />
    <Toasts />
  </main>
);

const root = createRootRoute({ validateSearch: DashboardSearchSchema, component: Fixture });
const route = createRoute({ getParentRoute: () => root, path: '/', component: () => null });

const router = createRouter({
  routeTree: root.addChildren([route]),
  history: createMemoryHistory({ initialEntries: ['/'] }),
});

await router.load();
createRoot(document.getElementById('root')!).render(
  <PreferencesProvider>
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </PreferencesProvider>,
);
