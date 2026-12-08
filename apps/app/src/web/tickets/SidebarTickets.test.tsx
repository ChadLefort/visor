/** @vitest-environment happy-dom */
import { afterEach, expect, test } from 'bun:test';

import { QueryClient, useQuery } from '@tanstack/react-query';
import { createRoute } from '@tanstack/react-router';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import type { Dashboard } from '@visor/shared/home/dashboard';
import { dashboard } from '@visor/shared/home/dashboard.fixture';

import { DASHBOARD_KEY } from '~/web/data/query-keys';
import { layout, setFold } from '~/web/preferences/layout';
import { renderWebComponent } from '~/web/testing/render.fixture';

import { TicketsPanel } from './SidebarTickets';

afterEach(() => {
  setFold('assignedCollapsed', false);
  setFold('ticketsCollapsed', false);
});

const LiveTickets = () => {
  const { data } = useQuery<Dashboard>({
    queryKey: DASHBOARD_KEY,
    queryFn: () => {
      throw new Error('Unexpected dashboard fetch');
    },
    enabled: false,
  });

  if (!data) return null;

  return <TicketsPanel dashboard={data} excluded={new Set()} selected="" onSelect={() => {}} />;
};

const renderPanel = async (
  initial: Dashboard,
  onAssigned: () => { key: string; summary: string }[],
) => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });

  const calls: string[] = [];

  await renderWebComponent(<LiveTickets />, {
    queryClient,
    dashboard: initial,
    route: '/development',
    routes: (root) => [
      createRoute({ getParentRoute: () => root, path: '/development', component: () => null }),
      createRoute({ getParentRoute: () => root, path: '/jira/$key', component: () => null }),
    ],
    handleRequest: async (request) => {
      const { pathname } = new URL(request.url);

      calls.push(pathname);

      if (pathname === '/api/jira/assigned') return Response.json(onAssigned());

      return Response.json({ error: 'Not found' }, { status: 404 });
    },
  });

  return { calls, queryClient };
};

test('auto-syncs assigned tickets when Jira REST is connected and updates the dashboard cache', async () => {
  const { calls, queryClient } = await renderPanel(
    { ...dashboard, jira: { ...dashboard.jira, panel: true } },
    () => [{ key: 'PROJ-77', summary: 'Assigned outside Visor' }],
  );

  await screen.findByRole('button', { name: 'Start PROJ-77: Assigned outside Visor' });
  expect(calls).toEqual(['/api/jira/assigned']);
  expect(queryClient.getQueryData<Dashboard>(DASHBOARD_KEY)?.jira.candidates).toEqual([
    { key: 'PROJ-77', summary: 'Assigned outside Visor' },
  ]);
});

test('preserves an existing Jira watcher error when assigned tickets refresh', async () => {
  const { queryClient } = await renderPanel(
    { ...dashboard, jira: { ...dashboard.jira, panel: true, error: 'No default model is set.' } },
    () => [{ key: 'PROJ-77', summary: 'Assigned outside Visor' }],
  );

  await screen.findByRole('button', { name: 'Start PROJ-77: Assigned outside Visor' });
  expect(queryClient.getQueryData<Dashboard>(DASHBOARD_KEY)?.jira).toMatchObject({
    candidates: [{ key: 'PROJ-77', summary: 'Assigned outside Visor' }],
    error: 'No default model is set.',
  });
});

test('manual refresh stays silent on mount without REST, updates candidates, and expands Assigned when items arrive', async () => {
  setFold('assignedCollapsed', true);

  let items: { key: string; summary: string }[] = [];

  const { calls } = await renderPanel(
    { ...dashboard, jira: { ...dashboard.jira, panel: false } },
    () => items,
  );

  expect(calls).toEqual([]);
  expect(layout.getState().assignedCollapsed).toBe(true);

  fireEvent.click(screen.getByRole('button', { name: 'Refresh assigned tickets' }));
  await waitFor(() => expect(calls).toHaveLength(1));
  expect(layout.getState().assignedCollapsed).toBe(true);

  items = [{ key: 'PROJ-88', summary: 'Just moved to building' }];
  fireEvent.click(screen.getByRole('button', { name: 'Refresh assigned tickets' }));
  await screen.findByRole('button', { name: 'Start PROJ-88: Just moved to building' });
  expect(layout.getState().assignedCollapsed).toBe(false);
});
