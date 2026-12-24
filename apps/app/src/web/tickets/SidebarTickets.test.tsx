/** @vitest-environment happy-dom */
import { afterEach, expect, test } from 'bun:test';

import { QueryClient, useQuery } from '@tanstack/react-query';
import { createRoute } from '@tanstack/react-router';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import type { Dashboard } from '@visor/shared/home/dashboard';
import { dashboard } from '@visor/shared/home/dashboard.fixture';

import type { InstalledTools } from '~/server/integrations/installed-tools-route';
import { installedToolsOptions } from '~/web/data/installed-tools';
import { DASHBOARD_KEY } from '~/web/data/query-keys';
import { layout, setFold } from '~/web/preferences/layout';
import { renderWebComponent } from '~/web/testing/render.fixture';

import { JiraCandidates } from './SidebarTickets';

afterEach(() => {
  setFold('assignedCollapsed', false);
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

  return <JiraCandidates dashboard={data} onSelect={() => {}} />;
};

const tools = (vm: boolean): InstalledTools => ({
  gh: true,
  cli: [],
  vm,
  visor: { inUse: { source: 'checkout' }, capabilities: { status: 'missing' } },
});

const renderPanel = async (
  initial: Dashboard,
  onAssigned: () => { key: string; summary: string }[] | Response,
  vm = true,
) => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });

  queryClient.setQueryData(installedToolsOptions.queryKey, tools(vm));

  const calls: string[] = [];

  await renderWebComponent(<LiveTickets />, {
    queryClient,
    dashboard: initial,
    route: '/work',
    routes: (root) => [
      createRoute({ getParentRoute: () => root, path: '/work', component: () => null }),
      createRoute({ getParentRoute: () => root, path: '/jira/$key', component: () => null }),
    ],
    handleRequest: async (request) => {
      const { pathname } = new URL(request.url);

      calls.push(pathname);

      if (pathname === '/api/jira/assigned') {
        const answer = onAssigned();

        return answer instanceof Response ? answer : Response.json(answer);
      }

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

test('refresh updates candidates, and opens a folded Assigned only when items arrive', async () => {
  setFold('assignedCollapsed', true);

  let items: { key: string; summary: string }[] = [];

  const { calls } = await renderPanel(
    { ...dashboard, jira: { ...dashboard.jira, panel: true } },
    () => items,
  );

  await waitFor(() => expect(calls).toHaveLength(1));
  fireEvent.click(await screen.findByRole('button', { name: 'Refresh assigned tickets' }));
  await waitFor(() => expect(calls).toHaveLength(2));
  expect(layout.getState().assignedCollapsed).toBe(true);

  items = [{ key: 'PROJ-88', summary: 'Just moved to building' }];
  fireEvent.click(await screen.findByRole('button', { name: 'Refresh assigned tickets' }));
  await screen.findByRole('button', { name: 'Start PROJ-88: Just moved to building' });
  expect(layout.getState().assignedCollapsed).toBe(false);
});

test('a failed read says what went wrong and keeps refresh', async () => {
  await renderPanel({ ...dashboard, jira: { ...dashboard.jira, panel: true } }, () =>
    Response.json({ error: 'Check Jira CLI sign-in and try again.' }, { status: 502 }),
  );

  expect((await screen.findByRole('alert')).textContent).toContain(
    'Check Jira CLI sign-in and try again.',
  );
  expect(screen.getByRole('button', { name: 'Refresh assigned tickets' })).toBeTruthy();
});

test.each([
  [true, ['Project default', 'This computer', 'VM']],
  [false, ['Project default', 'This computer']],
])('a ticket offers a VM only where devvm is installed (%p)', async (vm, offered) => {
  const summary = 'Assigned outside Visor';

  await renderPanel(
    { ...dashboard, jira: { ...dashboard.jira, candidates: [{ key: 'PROJ-77', summary }] } },
    () => [],
    vm,
  );

  fireEvent.click(await screen.findByRole('button', { name: 'Runs in: Project default' }));

  const labels = (await screen.findAllByRole('menuitemradio')).map(
    (item) => item.querySelector('[slot="label"]')?.textContent,
  );

  expect(labels).toEqual(offered);
});
