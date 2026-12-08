import { EditorView } from '@codemirror/view';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  createBrowserHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from '@tanstack/react-router';
import { createRoot } from 'react-dom/client';

import { PreferencesProvider } from '~/web/preferences/PreferencesProvider';

import '~/web/assets/styles/styles.css';
import '@visor/ui/assets/styles/tokens.css';
import '@visor/ui/assets/styles/typography.css';
import '@visor/ui/assets/styles/components.css';
import { PullChecks } from '~/web/github/PullChecks';
import '~/web/github/assets/github.css';
import { generalTicket } from '@visor/shared/home/dashboard.fixture';
import '~/web/panels/assets/panels.css';

import { ChecksButton } from './ChecksDialog';

const viewport = document.createElement('meta');

viewport.name = 'viewport';
viewport.content = 'width=device-width, initial-scale=1';
document.head.append(viewport);

const client = new QueryClient({
  defaultOptions: { queries: { retry: false, staleTime: Infinity } },
});

Object.assign(window, {
  stepView: (name: string) => {
    const row = Array.from(document.querySelectorAll('.step-log > li')).find(
      (item) => item.querySelector('.step-log-name')?.textContent === name,
    );

    const element = row?.querySelector<HTMLElement>('.cm-editor');

    return element ? EditorView.findFromDOM(element) : null;
  },
});

const conversation = new URLSearchParams(location.search).get('view') === 'conversation';

const Fixture = () => (
  <main style={{ padding: 16 }}>
    {conversation ? (
      <ChecksButton
        ticket={{
          ...generalTicket,
          key: 'PROJ-1',
          pullRequest: { number: 42, url: 'https://github.com/example/fixture/pull/42' },
        }}
      />
    ) : (
      // Framed as on the pull request page, which sets how its checks scroll.
      <div className="pull-panel-frame pull-checks-frame">
        <PullChecks
          repository="example/fixture"
          checks={[
            {
              name: 'Unit tests',
              workflow: 'CI',
              state: 'failed',
              runId: 7,
              jobId: 9,
              url: 'https://github.com/example/fixture/actions/runs/7/job/9',
            },
          ]}
        />
      </div>
    )}
  </main>
);

const root = createRootRoute({ component: Outlet });
const index = createRoute({ getParentRoute: () => root, path: '/', component: Fixture });

const actions = createRoute({
  getParentRoute: () => root,
  path: '/github/$owner/$repo/actions/runs/$id',
  component: () => <h1>Actions run details</h1>,
});

const router = createRouter({
  routeTree: root.addChildren([index, actions]),
  history: createBrowserHistory(),
});

await router.load();
createRoot(document.getElementById('root')!).render(
  <PreferencesProvider>
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </PreferencesProvider>,
);
