/** @vitest-environment happy-dom */
import { beforeEach, expect, test } from 'bun:test';

import { QueryClient } from '@tanstack/react-query';
import { createRoute, Outlet, useParams } from '@tanstack/react-router';
import { screen, waitFor, within } from '@testing-library/react';

import { DEMO_JIRA_BOARD } from '@/demo/jira-boards';
import { SETTINGS_KEY } from '@/web/settings/data';
import { renderWebComponent } from '@/web/testing/render.fixture';

import { boardChoice } from './board-choice';
import { jiraBackend } from './jira-backend.fixture';
import { JiraView } from './JiraView';
import { JiraSearchSchema } from './search';

beforeEach(() => boardChoice.clear());

// Where the parent's key on a sub-task's card leads.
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

const toggle = () => screen.getByRole('button', { name: /^Backlog/ });

const boardReads = (calls: string[]) =>
  calls.filter((call) => call === 'GET /api/jira/issues/board').length;

const stored = () =>
  (JSON.parse(localStorage.getItem('visor:jira:board') ?? '{}') as { state?: object }).state;

test('the backlog starts hidden, with its count, and shows and hides without reading Jira again', async () => {
  const jira = await open();

  expect(columns()[0]).toBe('To Do');
  expect(columns()).not.toContain('Backlog');
  expect(toggle().getAttribute('aria-pressed')).toBe('false');
  expect(toggle().getAttribute('aria-label')).toBe('Backlog, 3 hidden');
  expect(toggle().querySelector('.filter-chip-count')?.textContent).toBe('3');
  expect(screen.queryByText('TEST-440')).toBeNull();

  const reads = boardReads(jira.calls);

  await jira.user.click(toggle());
  await screen.findByRole('region', { name: 'Backlog' });
  expect(columns()[0]).toBe('Backlog');
  expect(toggle().getAttribute('aria-pressed')).toBe('true');
  expect(toggle().querySelector('.filter-chip-count')).toBeNull();
  expect(screen.getByText('TEST-440')).toBeDefined();
  expect(stored()).toMatchObject({ backlogs: ['1'] });

  await jira.user.click(toggle());
  await waitFor(() => expect(columns()).not.toContain('Backlog'));
  expect(stored()).toMatchObject({ backlogs: [] });
  expect(boardReads(jira.calls)).toBe(reads);
});

test('the hidden count follows the board filters, which leave out who is only in the backlog', async () => {
  const jira = await open();

  // Rick's one ticket is in the backlog, so he joins the people only when it shows.
  expect(screen.queryByRole('button', { name: 'Rick Adventure' })).toBeNull();

  await jira.user.click(screen.getByRole('button', { name: 'Unassigned' }));
  await waitFor(() => expect(toggle().getAttribute('aria-label')).toBe('Backlog, 2 hidden'));

  await jira.user.click(toggle());
  expect(await screen.findByRole('button', { name: 'Rick Adventure' })).toBeDefined();
});

test('someone chosen whose tickets are all in the backlog keeps their chip once it hides', async () => {
  const jira = await open();
  const rick = () => screen.getByRole('button', { name: 'Rick Adventure' });

  await jira.user.click(toggle());
  await jira.user.click(await screen.findByRole('button', { name: 'Rick Adventure' }));
  await jira.user.click(toggle());
  await waitFor(() => expect(columns()).not.toContain('Backlog'));
  expect(rick().getAttribute('aria-pressed')).toBe('true');

  // So she can be let go, and the board fills again.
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
  boardChoice.setState({ backlogs: ['1'] });

  await open();

  expect(columns()[0]).toBe('Backlog');
  expect(toggle().getAttribute('aria-pressed')).toBe('true');

  boardChoice.setState({ backlogs: ['3'] });
  await waitFor(() => expect(columns()).not.toContain('Backlog'));
});

test('a board without a backlog has no toggle', async () => {
  // Core Ops starts with its only To do column; the view reads its columns from Jira as it opens.
  await open(jiraBackend({ jiraBoard: { ...DEMO_JIRA_BOARD, id: 5, name: 'Core Ops' } }));
  await screen.findByRole('region', { name: 'Doing' });

  expect(columns()[0]).toBe('To Do');
  expect(screen.queryByRole('button', { name: /^Backlog/ })).toBeNull();
});

const card = (key: string) => document.querySelector(`[data-board-card="${key}"]`);

const columnOf = (key: string) => card(key)?.closest('.board-column')?.getAttribute('aria-label');

test('sub-tasks that left their parent’s column are cards there, marked with their parent', async () => {
  const jira = await open();

  await waitFor(() => expect(card('TEST-453')).not.toBeNull());

  // TEST-450 is in Code Review. Ready for QA shares that column, so TEST-452 stays on its card.
  expect(columnOf('TEST-450')).toBe('Code Review');
  expect(card('TEST-452')).toBeNull();
  expect(columnOf('TEST-453')).toBe('In Progress');
  expect(columnOf('TEST-454')).toBe('To Do');
  expect(columnOf('TEST-455')).toBe('Ready to Release');

  // The parent counts every sub-task, Done ones off the board too.
  expect(card('TEST-450')?.textContent).toContain('1 of 5 sub-tasks done');
  expect(card('TEST-417')?.textContent).not.toContain('sub-task');

  // The card names its parent in full, though the line on it may cut the summary short.
  const row = screen.getByRole('row', {
    name: 'Stream rows instead of loading them all, sub-task of TEST-450 Export chamber results as a spreadsheet',
  });

  expect(within(row).getByTitle('Export chamber results as a spreadsheet')).toBeDefined();

  // The parent's key goes to the parent, not to the sub-task the card opens.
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
