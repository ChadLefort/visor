import { expect, it } from 'bun:test';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { Dashboard } from '@visor/shared/home/dashboard';
import { dashboard } from '@visor/shared/home/dashboard.fixture';
import { renderToStaticMarkup } from 'react-dom/server';

import { DevelopmentOverview } from './WorkspaceStatus';

const LAST_POLL = '2026-10-28T12:00:00.000Z';

const overview = (jira: Dashboard['jira']) =>
  renderToStaticMarkup(
    <QueryClientProvider client={new QueryClient()}>
      <DevelopmentOverview dashboard={{ ...dashboard, jira }} />
    </QueryClientProvider>,
  );

it('shows the last Jira poll only while the watcher is on', () => {
  expect(overview({ enabled: true, baseline: true, lastPoll: LAST_POLL })).toContain('Last poll');
  expect(overview({ enabled: false, baseline: true, lastPoll: LAST_POLL })).not.toContain(
    'Last poll',
  );
});
