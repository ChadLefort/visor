/** @vitest-environment happy-dom */
import { expect, test } from 'bun:test';

import { QueryClient } from '@tanstack/react-query';
import { createRoute, Outlet, useParams } from '@tanstack/react-router';
import { screen, waitFor, within } from '@testing-library/react';
import { persistedSeed } from '@visor/ui/state/persisted.fixture';

import { DEMO_JIRA_BOARD } from '~/demo/jira-boards';
import { SETTINGS_KEY } from '~/web/settings/data';
import { renderWebComponent } from '~/web/testing/render.fixture';

import { jiraBackend } from './jira-backend.fixture';
import { JiraView } from './JiraView';
import { JiraSearchSchema } from './search';

const IssueHeading = () => <h1>Issue {useParams({ strict: false }).key}</h1>;

const open = async (backend = jiraBackend(), route = '/jira/') => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });

  queryClient.setQueryData(SETTINGS_KEY, await backend.settings.snapshot());

  const view = await renderWebComponent(<Outlet />, {
    queryClient,
    handleRequest: backend.handleRequest,
    route,
    routes: (root) => {
      const workspace = createRoute({ getParentRoute: () => root, id: '_workspace' });

      return [
        workspace.addChildren([
          createRoute({
            getParentRoute: () => workspace,
            path: '/jira/',
            validateSearch: JiraSearchSchema,
            component: JiraView,
          }),
          createRoute({
            getParentRoute: () => workspace,
            path: '/jira/$key',
            component: IssueHeading,
          }),
        ]),
      ];
    },
  });

  await screen.findByRole('region', { name: 'To Do' });

  return { ...view, ...backend };
};

const columns = () =>
  [...document.querySelectorAll('.board-column')].map((column) =>
    column.getAttribute('aria-label'),
  );

const filters = () => screen.getByRole('button', { name: /^Board filters/ });

type User = Awaited<ReturnType<typeof open>>['user'];

const inFilters = async (user: User, act: (backlog: HTMLElement) => Promise<void> | void) => {
  await user.click(filters());
  await act(await screen.findByRole('menuitemcheckbox', { name: /^Backlog/ }));
  await user.keyboard('{Escape}');
  await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
};

const toggleBacklog = (user: User) => inFilters(user, (backlog) => user.click(backlog));

const BOARD_KEY = 'visor:jira:board';

// oxlint-disable-next-line visor/comments -- browsers sync other windows via the storage event
const storeBacklogs = (backlogs: string[]) => {
  localStorage.setItem(BOARD_KEY, persistedSeed({ backlogs }));
  window.dispatchEvent(new StorageEvent('storage', { key: BOARD_KEY }));
};

test('the backlog’s count follows the board filters, which leave out who is only in the backlog', async () => {
  const jira = await open();

  expect(screen.queryByRole('button', { name: 'Rick Adventure' })).toBeNull();

  await jira.user.click(screen.getByRole('button', { name: 'Unassigned' }));
  await inFilters(jira.user, (backlog) =>
    expect(backlog.querySelector('.filter-chip-count')?.textContent).toBe('2'),
  );

  await toggleBacklog(jira.user);
  expect(await screen.findByRole('button', { name: 'Rick Adventure' })).toBeDefined();
});

test('someone chosen whose tickets are all in the backlog keeps their chip once it hides', async () => {
  const jira = await open();
  const rick = () => screen.getByRole('button', { name: 'Rick Adventure' });

  await toggleBacklog(jira.user);
  await jira.user.click(await screen.findByRole('button', { name: 'Rick Adventure' }));
  await toggleBacklog(jira.user);
  await waitFor(() => expect(columns()).not.toContain('Backlog'));
  expect(rick().getAttribute('aria-pressed')).toBe('true');

  await jira.user.click(rick());
  await screen.findByText('TEST-421');
});

test('a link that chooses someone only in the hidden backlog shows their chip', async () => {
  await open(jiraBackend(), '/jira/?people=demo-rick');

  expect(
    (await screen.findByRole('button', { name: 'Rick Adventure' })).getAttribute('aria-pressed'),
  ).toBe('true');
});

test('a device that showed the backlog keeps it shown, for that board only', async () => {
  storeBacklogs(['1']);

  await open();

  expect(columns()[0]).toBe('Backlog');
  expect(filters().getAttribute('aria-label')).toBe('Board filters: Backlog');

  storeBacklogs(['3']);
  await waitFor(() => expect(columns()).not.toContain('Backlog'));
});

test('a board without a backlog has no filter for it', async () => {
  const jira = await open(
    jiraBackend({ jiraBoard: { ...DEMO_JIRA_BOARD, id: 5, name: 'Core Ops' } }),
  );

  await screen.findByRole('region', { name: 'Doing' });

  expect(columns()[0]).toBe('To Do');

  await jira.user.click(filters());
  expect(screen.queryByRole('menuitemcheckbox', { name: /^Backlog/ })).toBeNull();
});

const card = (key: string) => document.querySelector(`[data-board-card="${key}"]`);

const columnOf = (key: string) => card(key)?.closest('.board-column')?.getAttribute('aria-label');

test('sub-tasks that left their parent’s column are cards there, marked with their parent', async () => {
  const jira = await open();

  await waitFor(() => expect(card('TEST-453')).not.toBeNull());

  expect(columnOf('TEST-450')).toBe('Code Review');
  expect(card('TEST-452')).toBeNull();
  expect(columnOf('TEST-453')).toBe('In Progress');
  expect(columnOf('TEST-454')).toBe('To Do');
  expect(columnOf('TEST-455')).toBe('Ready to Release');

  expect(card('TEST-450')?.textContent).toContain('1 of 5 sub-tasks done');
  expect(card('TEST-417')?.textContent).not.toContain('sub-task');

  const row = screen.getByRole('row', {
    name: 'Stream rows instead of loading them all, sub-task of TEST-450 Export chamber results as a spreadsheet',
  });

  expect(within(row).getByTitle('Export chamber results as a spreadsheet')).toBeDefined();

  await jira.user.click(within(row).getByRole('link', { name: 'TEST-450' }));
  expect(await screen.findByRole('heading', { name: 'Issue TEST-450' })).toBeDefined();
  expect(jira.router.state.location.pathname).toBe('/jira/TEST-450');
  expect(jira.router.history.length).toBe(2);
});

test("the board's filter finds a sub-task by its parent's key", async () => {
  const jira = await open(jiraBackend(), '/jira/?q=TEST-450');

  await waitFor(() => expect(card('TEST-453')).not.toBeNull());
  expect(card('TEST-450')).not.toBeNull();
  expect(card('TEST-455')).not.toBeNull();
  expect(card('TEST-417')).toBeNull();

  await jira.user.click(screen.getByRole('button', { name: 'Greg Wheatley' }));
  await waitFor(() => expect(card('TEST-450')).toBeNull());
  expect(card('TEST-454')).not.toBeNull();
});

test('a person chosen on another board leaves this one whole', async () => {
  await open(jiraBackend(), '/jira/?people=nobody');

  expect(await screen.findByText('TEST-421')).toBeDefined();
});

test('clearing the board filters clears the chosen people too', async () => {
  const jira = await open();
  const unassigned = () => screen.getByRole('button', { name: 'Unassigned' });

  await inFilters(jira.user, () =>
    jira.user.click(screen.getByRole('menuitemcheckbox', { name: /^Sub-task/ })),
  );
  await jira.user.click(unassigned());
  await waitFor(() => expect(unassigned().getAttribute('aria-pressed')).toBe('true'));
  await jira.user.click(filters());
  await jira.user.click(await screen.findByRole('menuitem', { name: 'Clear filters' }));
  await jira.user.keyboard('{Escape}');
  await waitFor(() => expect(unassigned().getAttribute('aria-pressed')).toBe('false'));
  expect(jira.router.state.location.search).toEqual({});
});
