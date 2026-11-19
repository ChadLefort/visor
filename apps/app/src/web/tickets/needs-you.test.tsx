/** @vitest-environment happy-dom */
import { afterEach, expect, it } from 'bun:test';

import { QueryClient } from '@tanstack/react-query';
import { screen } from '@testing-library/react';
import { DEFAULT_JIRA_BOARD } from '@visor/shared/jira-panel';

import { DASHBOARD_KEY } from '@/web/data/query-keys';
import { pullsOptions } from '@/web/github/queries';
import { boardChoice } from '@/web/jira/board-choice';
import { boardIssuesOptions } from '@/web/jira/queries';
import { SETTINGS_KEY } from '@/web/settings/data';
import { deliverySettingsFixture } from '@/web/settings/fixtures.test-utils';
import {
  sidebarHandoffIssues,
  sidebarHandoffPulls,
  sidebarRouteDashboard,
} from '@/web/shell/sidebar-routes-data.fixture';
import { renderWebComponent } from '@/web/testing/render.fixture';

import { useNeeds } from './needs-you';

afterEach(() => boardChoice.clear());

const Handoffs = () => (
  <output>
    {useNeeds()
      .handoffs.map(({ id }) => id)
      .join(' ')}
  </output>
);

// Another board this device follows, mapped so nothing on it hands off.
const other = { ...DEFAULT_JIRA_BOARD, id: 99, name: 'Core Ops', stages: {} };

it("hands off the default board's tickets whichever board this device follows", async () => {
  const queryClient = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
  const issues = sidebarHandoffIssues.map((issue) => ({ ...issue, mine: true }));

  queryClient.setQueryData(DASHBOARD_KEY, sidebarRouteDashboard);
  queryClient.setQueryData(SETTINGS_KEY, {
    ...deliverySettingsFixture,
    settings: { ...deliverySettingsFixture.settings, jiraBoards: [other] },
  });
  queryClient.setQueryData(boardIssuesOptions().queryKey, issues);
  queryClient.setQueryData(boardIssuesOptions(99).queryKey, []);
  queryClient.setQueryData(pullsOptions.queryKey, sidebarHandoffPulls);
  boardChoice.setState({ current: 99, recent: [99] });

  await renderWebComponent(<Handoffs />, { dashboard: null, queryClient });

  expect((await screen.findByRole('status')).textContent).toContain('jira:PROJ-11');
});
