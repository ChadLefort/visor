/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { Outlet } from '@tanstack/react-router';
import { screen, waitFor } from '@testing-library/react';

import { renderWebComponent } from '~/web/testing/render.fixture';

import { sidebarRoutesBackend } from './sidebar-routes-backend.fixture';
import { expectedRows } from './sidebar-routes-data.fixture';
import {
  sidebarRoutesClient,
  SidebarRoutesProviders,
  sidebarRoutesTree,
} from './SidebarRoutes.fixture';

const NEEDS_YOU = '[role="grid"][aria-label="Needs you"]';

const all = (selector: string, root: ParentNode = document) => [
  ...root.querySelectorAll<HTMLElement>(selector),
];

const one = <T extends HTMLElement = HTMLElement>(
  selector: string,
  root: ParentNode = document,
) => {
  const found = root.querySelector<T>(selector);

  if (!found) throw new Error(`Nothing matches ${selector}.`);

  return found;
};

const path = () => one('output').textContent;

// Needs you as the desktop sidebar shows it; where it sits and how it looks is the Chrome test's.
const attention = () => {
  const nav = one(NEEDS_YOU);

  return {
    headings: all('.ticket-heading-toggle').filter((button) =>
      button.textContent?.includes('Needs you'),
    ).length,
    rows: all('.ticket-summary', nav).map((row) => row.textContent),
    more: document.querySelector('.sidebar-priority .priority-more')?.textContent ?? '',
    hidden: nav.hidden,
  };
};

const openSidebar = async (query = '') => {
  const backend = sidebarRoutesBackend(query);

  const view = await renderWebComponent(
    <SidebarRoutesProviders>
      <Outlet />
    </SidebarRoutesProviders>,
    {
      dashboard: null,
      queryClient: sidebarRoutesClient(new URLSearchParams(query)),
      route: '/development',
      routes: (root) => sidebarRoutesTree(root),
      handleRequest: backend.handleRequest,
    },
  );

  await waitFor(() => expect(path()).toBe('/development'));

  const navigate = async (label: string, to: string) => {
    await view.user.click(one(`.desktop-ticket-sidebar .workspace-nav[aria-label="${label}"]`));
    await waitFor(() => expect(path()).toBe(to));
  };

  const search = async (text: string) => {
    await view.user.click(one('.conversation-search-trigger'));
    await waitFor(() => expect(document.activeElement?.matches('input[type=search]')).toBe(true));
    await view.user.keyboard(text);
  };

  const filters = () =>
    view.aria.createTester('Menu', {
      root: one('.conversation-filter-trigger'),
      interactionType: 'mouse',
    });

  // Chooses a filter, leaving the menu open as a choice does.
  const chooseFilter = async (label: string) => {
    const menu = filters();

    await menu.open();

    const option = menu.getOptions().find((item) => item.textContent?.startsWith(label));

    if (!option) throw new Error(`No filter reads ${label}.`);

    await view.user.click(option);

    return menu;
  };

  const openRow = async (text: string, to: string) => {
    const row = all('.needs-you-item').find((item) => item.textContent?.includes(text));

    if (!row) throw new Error(`No Needs you row reads ${text}.`);

    await view.user.click(row);
    await waitFor(() => expect(path()).toBe(to));
  };

  const showMore = async () => {
    await view.user.click(one('.sidebar-priority .priority-more'));
    await waitFor(() =>
      expect(one('.sidebar-priority .priority-more').textContent).toBe('Show fewer'),
    );
  };

  return { ...view, ...backend, navigate, search, filters, chooseFilter, openRow, showMore };
};

type Sidebar = Awaited<ReturnType<typeof openSidebar>>;

const searchConversations = async (sidebar: Sidebar) => {
  await sidebar.search('no matching fixture');
  await waitFor(() =>
    expect(one('.sidebar-route-content').textContent).toContain('No conversations match'),
  );
  expect(attention()).toMatchObject({ rows: expectedRows, headings: 1, hidden: false });

  const menu = await sidebar.chooseFilter('Done');

  await waitFor(() =>
    expect(one('.conversation-filter-trigger').getAttribute('aria-label')).toBe(
      'Filter conversations: Done',
    ),
  );
  await sidebar.user.keyboard('{Escape}');
  await waitFor(() => expect(menu.getMenu()).toBeNull());
  expect(attention()).toMatchObject({ rows: expectedRows, headings: 1, hidden: false });
};

const assertSearchIsolation = async (sidebar: Sidebar) => {
  await sidebar.navigate('Jira', '/jira');
  await sidebar.search('missing jira');
  await waitFor(() =>
    expect(one('.sidebar-route-content').textContent).toContain('No matching tickets'),
  );
  expect(attention()).toMatchObject({ rows: expectedRows, headings: 1, hidden: false });
  await sidebar.navigate('Development', '/development');
  expect(one<HTMLInputElement>('input[type=search]').value).toBe('no matching fixture');
  expect(one('.conversation-filter-trigger').getAttribute('aria-label')).toBe(
    'Filter conversations: Done',
  );
  expect(attention()).toMatchObject({ rows: expectedRows, headings: 1 });
};

const current = () => all(`${NEEDS_YOU} [aria-current="page"]`);

const assertItemNavigation = async (sidebar: Sidebar) => {
  for (const [summary, to] of [
    ['Standup', '/chat/chat-finished'],
    ['Project response', '/projects/chat-project'],
    ['Approve implementation', '/development/local-approval'],
  ] as const) {
    await sidebar.navigate('Jira', '/jira');

    const row = all(`${NEEDS_YOU} .ticket-item`).find((item) =>
      item.textContent?.includes(summary),
    );

    if (!row) throw new Error(`No Needs you row reads ${summary}.`);

    await sidebar.user.click(row);
    await waitFor(() => expect(path()).toBe(to));
    expect(current().map((item) => one('.ticket-summary', item).textContent)).toEqual([summary]);
  }

  await sidebar.navigate('Calendar', '/calendar');
  expect(current()).toHaveLength(0);
  expect(
    one(`${NEEDS_YOU} [aria-label="Remote approval on Linked fixture"]`).hasAttribute(
      'aria-current',
    ),
  ).toBe(false);
};

it('keeps attention independent of route search and preserves original conversation navigation', async () => {
  const sidebar = await openSidebar();

  await searchConversations(sidebar);
  await assertSearchIsolation(sidebar);
  await assertItemNavigation(sidebar);
});

const handoffRows = () =>
  all(`${NEEDS_YOU} .needs-you-item`).map((row) => [
    one('.mono', row).textContent,
    one('.ticket-summary', row).textContent,
    one('.needs-you-reason', row).textContent,
  ]);

const githubRows = () =>
  all('[aria-label="GitHub pull requests"] section').map((section) => [
    section.getAttribute('aria-label'),
    all('.ticket-item .mono', section).map((row) => row.textContent),
  ]);

const expectGithubRows = (rows: string[]) =>
  waitFor(() => expect(githubRows()).toEqual([['example/storefront', rows]]));

// GitHub's sidebar leaves PRs to the Needs you rows that show them, but keeps the open one, and a
// search or filter looks through them all again.
const assertGithubSidebar = async (sidebar: Sidebar) => {
  await sidebar.navigate('GitHub', '/github');
  await expectGithubRows(['#22']);
  await sidebar.openRow('storefront#21', '/github/example/storefront/pull/21');
  await expectGithubRows(['#21', '#22']);
  await sidebar.search('#2');
  await expectGithubRows(['#21', '#22', '#20']);
  await sidebar.user.click(screen.getByRole('button', { name: 'Clear search' }));
  await expectGithubRows(['#21', '#22']);
  await sidebar.chooseFilter('Review requests');
  await expectGithubRows(['#20']);
};

it('lists handoffs, failing PRs and review requests after agent rows and opens them in place', async () => {
  const sidebar = await openSidebar('?handoffs');

  await waitFor(() =>
    expect(attention()).toMatchObject({
      rows: [...expectedRows, 'Merge PR Merge fixture'],
      more: 'Show 4 more',
    }),
  );
  await sidebar.showMore();
  expect(handoffRows()).toEqual([
    ['PROJ-11', 'Merge PR Merge fixture', 'QA passed · storefront#11 approved and passing'],
    [
      'PROJ-12',
      'Unblock merge Blocked merge fixture',
      'QA passed · merge blocked: checks failing on storefront#12',
    ],
    ['storefront#21', 'Fix checks Fix a flaky test', 'Checks failing on storefront#21'],
    ['PROJ-13', 'Move to In QA QA handoff fixture', 'In Review · storefront#13 approved'],
    ['storefront#20', 'Review PR Review fixture', 'Requested by alice on storefront#20'],
  ]);

  await sidebar.openRow('PROJ-11', '/jira/PROJ-11');

  // Opening one leaves Needs you as it was, with that row marked as the open page.
  expect({
    current: document.querySelector('.needs-you-item[aria-current="page"] .mono')?.textContent,
    more: one('.priority-more').textContent,
    rows: all('.needs-you-item').length,
  }).toEqual({ current: 'PROJ-11', more: 'Show fewer', rows: 5 });

  // My tickets leaves those to Needs you and says what the rest wait on.
  expect(
    all('[aria-label="My Jira tickets"] .ticket-item').map((row) => [
      one('.mono', row).textContent,
      row.querySelector('.jira-waiting')?.textContent ?? '',
    ]),
  ).toEqual([
    ['PROJ-1', ''],
    ['PROJ-14', 'Waiting on QA'],
  ]);

  await assertGithubSidebar(sidebar);
});

it('leads Needs you with a meeting starting soon and a due todo, in seven rows', async () => {
  const sidebar = await openSidebar('?handoffs&calendar');

  await waitFor(() => expect(attention().rows[0]).toBe('In 10 min Dentist'));
  expect(attention()).toMatchObject({
    rows: [
      'In 10 min Dentist',
      'Due Water the plants',
      'Approve implementation',
      'Resolve blocker',
      'Waiting for direction',
      'Standup',
      'Project response',
    ],
    more: 'Show 6 more',
  });
  await sidebar.openRow('Dentist', '/calendar');
  await sidebar.openRow('Water the plants', '/todos');
});

it('gives a calendar row’s title the room, with its time, calendar and reminder on hover', async () => {
  const sidebar = await openSidebar('?handoffs&calendar');

  await waitFor(() => expect(all('.needs-you-item').length).toBeGreaterThan(1));

  const [meeting, todo] = all('.needs-you-item').slice(0, 2);

  if (!meeting || !todo) throw new Error('The calendar rows are missing.');

  expect(meeting.querySelector('.mono')).toBeNull();
  expect(meeting.getAttribute('aria-label')).toMatch(
    /^In 10 min Dentist, .+ to .+ · Family · Reminder 15 min before$/,
  );
  expect(todo.querySelector('.mono')).toBeNull();
  expect(todo.getAttribute('aria-label')).toMatch(/^Due Water the plants, Todo due /);

  // The event's mark is its own calendar's icon and color, as Calendar shows it.
  const mark = one('.needs-you-mark', meeting);

  expect([
    mark
      .getAttribute('class')
      ?.split(' ')
      .find((name) => name.startsWith('lucide-')),
    mark.style.color,
  ]).toEqual(['lucide-users', 'var(--cyan)']);

  await sidebar.user.hover(meeting);
  await waitFor(() =>
    expect(document.querySelector('.button-tooltip')?.textContent ?? '').toEndWith(
      'Family · Reminder 15 min before',
    ),
  );
});
