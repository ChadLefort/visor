/** @vitest-environment happy-dom */
import { expect, test } from 'bun:test';

import { QueryClient } from '@tanstack/react-query';
import { createRoute, Outlet } from '@tanstack/react-router';
import { screen, waitFor } from '@testing-library/react';
import type { Dashboard } from '@visor/shared/home/dashboard';
import { dashboard, generalTicket } from '@visor/shared/home/dashboard.fixture';
import type { JiraIssueDetail } from '@visor/shared/jira/jira-panel';

import { DEMO_JIRA_BOARD } from '~/demo/jira-boards';
import { ticketPullsOptions } from '~/web/github/queries';
import { DashboardSearchSchema } from '~/web/router/search';
import { SETTINGS_KEY } from '~/web/settings/data';
import { settingsFixture } from '~/web/settings/fixtures.test-utils';
import { renderWebComponent } from '~/web/testing/render.fixture';

import { IssuePage } from './IssuePage';
import { issueOptions } from './queries';

const baseIssue: JiraIssueDetail = {
  key: 'TEST-91',
  summary: 'Start straight from the issue page',
  status: 'To Do',
  statusId: '10000',
  statusCategory: 'new',
  type: 'Story',
  priority: 'Medium',
  updated: '2026-12-03T10:00:00.000Z',
  viewer: 'demo-chell',
  description: 'Details',
  descriptionEditable: false,
  labels: [],
  subtasks: [],
  comments: [],
};

const renderIssue = async (
  issue: JiraIssueDetail,
  {
    boardData = dashboard,
    handleRequest,
  }: {
    boardData?: Dashboard;
    handleRequest?: (request: Request) => Response | Promise<Response> | undefined;
  } = {},
) => {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false, refetchOnWindowFocus: false, staleTime: Infinity },
      mutations: { retry: false },
    },
  });

  queryClient.setQueryData(SETTINGS_KEY, {
    ...settingsFixture,
    settings: { ...settingsFixture.settings, jiraBoard: DEMO_JIRA_BOARD },
  });
  queryClient.setQueryData(issueOptions(issue.key).queryKey, issue);
  queryClient.setQueryData(ticketPullsOptions(issue.key).queryKey, []);

  const view = await renderWebComponent(<Outlet />, {
    queryClient,
    dashboard: {
      ...boardData,
      jira: { enabled: false, baseline: false, panel: true },
    },
    route: `/jira/${issue.key}`,
    handleRequest,
    routes: (root) => {
      const workspace = createRoute({
        getParentRoute: () => root,
        id: '_workspace',
        validateSearch: DashboardSearchSchema,
      });

      return [
        workspace.addChildren([
          createRoute({ getParentRoute: () => workspace, path: '/jira', component: () => null }),
          createRoute({
            getParentRoute: () => workspace,
            path: '/jira/$key',
            component: IssuePage,
          }),
        ]),
      ];
    },
  });

  await screen.findByRole('heading', { name: issue.summary });

  return view;
};

test('shows Start in Development immediately after assigning and moving without waiting for candidates or refetch', async () => {
  const holdRefetch = Promise.withResolvers<Response>();

  const { user } = await renderIssue(baseIssue, {
    handleRequest: (request) => {
      const { pathname } = new URL(request.url);

      if (pathname === '/api/jira/issues/TEST-91/users') {
        return Response.json([{ accountId: 'demo-chell', name: 'Chell' }]);
      }

      if (pathname === '/api/jira/issues/TEST-91/transitions' && request.method === 'GET') {
        return Response.json([
          { id: '3', name: 'Start work', status: 'In Progress', statusCategory: 'indeterminate' },
        ]);
      }

      if (
        (pathname === '/api/jira/issues/TEST-91/assignee' ||
          pathname === '/api/jira/issues/TEST-91/transitions') &&
        request.method === 'POST'
      ) {
        return Response.json({ ok: true });
      }

      if (pathname === '/api/jira/issues/TEST-91' && request.method === 'GET') {
        return holdRefetch.promise;
      }

      return Response.json([]);
    },
  });

  try {
    expect(screen.queryByRole('button', { name: 'Start in Development' })).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Assignee: Unassigned. Change assignee' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Assign to me' }));
    await screen.findByRole('button', { name: 'Assignee: Chell. Change assignee' });
    expect(screen.queryByRole('button', { name: 'Start in Development' })).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Status: To Do. Change status' }));
    await user.click(await screen.findByRole('menuitem', { name: /In Progress/ }));

    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Start in Development' })).toBeTruthy(),
    );
  } finally {
    holdRefetch.resolve(
      Response.json({
        ...baseIssue,
        status: 'In Progress',
        statusId: '3',
        assignee: { accountId: 'demo-chell', name: 'Chell' },
      }),
    );
  }
});

const buildingIssue: JiraIssueDetail = {
  ...baseIssue,
  status: 'In Progress',
  statusId: '3',
  assignee: { accountId: 'demo-chell', name: 'Chell' },
};

test('hides Start in Development when the issue is marked started (including archived)', async () => {
  await renderIssue({ ...buildingIssue, started: true });
  expect(screen.queryByRole('button', { name: 'Start in Development' })).toBeNull();
});

test('hides Start in Development when the issue is already open on the dashboard', async () => {
  await renderIssue(buildingIssue, {
    boardData: {
      ...dashboard,
      tickets: [{ ...generalTicket, key: buildingIssue.key, source: 'jira', kind: 'coding' }],
    },
  });
  expect(screen.queryByRole('button', { name: 'Start in Development' })).toBeNull();
});
