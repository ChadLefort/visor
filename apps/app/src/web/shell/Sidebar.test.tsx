/** @vitest-environment happy-dom */
import { afterEach, expect, it, spyOn } from 'bun:test';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from '@tanstack/react-router';
import { screen, within } from '@testing-library/react';
import type { Ticket } from '@visor/shared/chats/ticket';
import type { Dashboard } from '@visor/shared/home/dashboard';
import { dashboard, generalTicket, withSections } from '@visor/shared/home/dashboard.fixture';
import type { JiraBoard } from '@visor/shared/jira/jira-panel';
import { priorityItems } from '@visor/shared/needs-you/priority';
import { renderToStaticMarkup } from 'react-dom/server';

import { DASHBOARD_KEY } from '~/web/data/query-keys';
import { boardIssuesOptions, JIRA_ASSIGNED_KEY } from '~/web/jira/queries';
import { layout, setFold } from '~/web/preferences/layout';
import { DashboardSearchSchema } from '~/web/router/search';
import { SETTINGS_KEY } from '~/web/settings/data';
import { settingsFixture } from '~/web/settings/fixtures.test-utils';
import { sidebarItems } from '~/web/tickets/filters';
import { cachedNeedsSources, seedNeeds } from '~/web/tickets/needs-backend.fixture';
import { todo as todoFixture } from '~/web/todos/todo.fixture';

import { Sidebar } from './Sidebar';
import { useSidebarLayout } from './useSidebarLayout';

const renderSidebar = async (
  entry: string,
  given?: Dashboard,
  client = new QueryClient(),
  { answered = true } = {},
) => {
  const data = given && withSections(given);

  if (data) client.setQueryData(DASHBOARD_KEY, data);

  // Needs you as the server would list it, since a static render can't wait for its read.
  if (data && answered) await seedNeeds(client, cachedNeedsSources(client));

  const root = createRootRoute({ component: Outlet });

  const index = createRoute({
    getParentRoute: () => root,
    path: entry.split('?')[0],
    validateSearch: DashboardSearchSchema,
    component: () => <Sidebar dashboard={data} selected="PROJ-9" onSelect={() => {}} />,
  });

  const router = createRouter({
    routeTree: root.addChildren([index]),
    history: createMemoryHistory({ initialEntries: [entry] }),
  });

  await router.load();

  document.body.innerHTML = renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  client.clear();
};

afterEach(() => document.body.replaceChildren());

const button = (name: string | RegExp) => screen.getByRole('button', { name });

const list = (name: string) => screen.queryByRole('grid', { name });

const rowsReading = (summary: string) => screen.queryAllByText(summary, { exact: true }).length;

const shows = (text: string) => document.body.textContent?.includes(text) ?? false;

it('uses the shared sidebar density from the dashboard', async () => {
  const appearance = { theme: 'one-dark', custom: [], sidebarDensity: 'compact' } as const;

  const cards = () => screen.getByRole('complementary').dataset.cards;

  await renderSidebar('/', { ...dashboard, appearance: { ...appearance, custom: [] } });
  expect(cards()).toBe('compact');

  await renderSidebar('/', {
    ...dashboard,
    appearance: { ...appearance, custom: [], sidebarDensity: 'comfortable' },
  });
  expect(cards()).not.toBe('compact');
});

it("counts the todos due today on the rail's Todos button", async () => {
  const day = 86_400_000;

  const todo = (id: number, dueAt?: number) => ({
    ...todoFixture,
    id: `todo-${id}2345678-1234-4234-8234-123456789abc`,
    ...(dueAt === undefined ? {} : { dueAt: new Date(dueAt).toISOString() }),
  });

  await renderSidebar('/', {
    ...dashboard,
    todos: [todo(1, Date.now() - day), todo(2, Date.now()), todo(3), todo(4, Date.now() + 3 * day)],
  });
  expect(button('Todos, 2 due today').textContent).toBe('2Todos');
  expect(button('Work')).toBeTruthy();

  await renderSidebar('/', { ...dashboard, todos: [todo(3)] });
  expect(button('Todos').textContent).toBe('Todos');

  await renderSidebar('/', {
    ...dashboard,
    todos: Array.from({ length: 120 }, (_, index) => todo(index + 10, Date.now() - day)),
  });
  expect(button('Todos, 120 due today').textContent).toBe('99+Todos');
});

it('offers explicit refresh with automatic intake off and makes no network request on render', async () => {
  const fetch = spyOn(globalThis, 'fetch');

  try {
    await renderSidebar('/', {
      ...dashboard,
      jira: {
        enabled: false,
        baseline: false,
        candidates: [{ key: 'PROJ-5011', summary: 'Assigned fixture' }],
      },
    });

    expect(screen.getByRole('link', { name: 'Visor home' })).toBeTruthy();
    expect(button('Refresh assigned tickets').textContent).toBe('');
    expect(button('Start PROJ-5011: Assigned fixture')).toBeTruthy();

    const assigned = within(screen.getByRole('heading', { name: /^Assigned/ })).getByRole('button');

    expect(assigned.textContent).toBe('Assigned1');
    expect(assigned.getAttribute('aria-expanded')).toBe('true');
    expect(fetch).not.toHaveBeenCalled();
  } finally {
    fetch.mockRestore();
  }
});

it('shows persisted candidates even without a watcher baseline and excludes admitted tickets', async () => {
  await renderSidebar('/', {
    ...dashboard,
    jira: {
      ...dashboard.jira,
      candidates: [
        { key: 'PROJ-5011', summary: 'Fresh assigned fixture' },
        { key: 'PROJ-5012', summary: 'Already started fixture' },
      ],
    },
    tickets: [
      {
        key: 'PROJ-5012',
        summary: 'Existing',
        status: 'stopped',
        stage: 'research',
        stages: [],
        mode: 'manual',
        description: '',
        source: 'jira',
        kind: 'coding',
        conversationId: 'conversation',
        createdAt: '',
        updatedAt: '',
        results: [],
      },
    ],
  });

  expect(button('Start PROJ-5011: Fresh assigned fixture')).toBeTruthy();
  expect(screen.queryByRole('button', { name: /^Start PROJ-5012/ })).toBeNull();
  expect(screen.getByRole('heading', { name: /^Assigned/ }).textContent).toBe('Assigned1');
});

it('shows loading, empty, and actionable failure states for manual refresh', async () => {
  const loading = new QueryClient();

  loading
    .getQueryCache()
    .build(loading, { queryKey: JIRA_ASSIGNED_KEY })
    .setState({ fetchStatus: 'fetching' });

  await renderSidebar('/', dashboard, loading);
  expect(button('Refreshing assigned tickets')).toBeTruthy();

  await renderSidebar('/', dashboard);
  expect(screen.getByRole('heading', { name: /^Assigned/ }).textContent).toBe('Assigned');

  await renderSidebar('/', { ...dashboard, jira: { ...dashboard.jira, candidates: [] } });
  expect(
    shows(
      'No unstarted tickets assigned to you in In Progress. Move one there in Jira, then refresh.',
    ),
  ).toBe(true);
  expect(screen.getByRole('heading', { name: /^Assigned/ }).textContent).toBe('Assigned0');

  const failed = new QueryClient();

  failed
    .getQueryCache()
    .build(failed, { queryKey: JIRA_ASSIGNED_KEY })
    .setState({ error: new Error('Check Jira CLI sign-in and try again.'), status: 'error' });

  await renderSidebar('/', dashboard, failed);
  expect(screen.getByRole('alert').textContent).toContain('Check Jira CLI sign-in and try again.');
  expect(button('Refresh assigned tickets')).toBeTruthy();
});

it("says nothing waits after the watcher's clean poll, naming the default board's building lanes", async () => {
  const board = {
    name: 'CL board',
    projectKeys: ['CL'],
    columns: [
      { name: 'On-Deck', statuses: [{ id: '1', name: 'On-Deck' }] },
      { name: 'Developing', statuses: [{ id: '2', name: 'Developing' }] },
    ],
    stages: { 1: 'new', 2: 'building' },
  } satisfies JiraBoard;

  const render = async (jira: Dashboard['jira']) => {
    const client = new QueryClient();

    client.setQueryData(SETTINGS_KEY, {
      ...settingsFixture,
      settings: { ...settingsFixture.settings, jiraBoard: board },
    });
    await renderSidebar('/', { ...dashboard, jira }, client);
  };

  const polled = { enabled: true, baseline: true, lastPoll: '2026-11-15T10:00:00.000Z' };

  await render({ ...polled, candidates: [] });
  expect(
    shows(
      'No unstarted tickets assigned to you in Developing. Move one there in Jira, then refresh.',
    ),
  ).toBe(true);

  await render({ ...polled, candidates: [], error: 'Jira polling failed.' });
  expect(shows('No unstarted tickets')).toBe(false);

  await render({ enabled: true, baseline: false });
  expect(shows('No unstarted tickets')).toBe(false);
});

it('opens an assigned Jira item independently of its explicit Start button and shares pending state', async () => {
  const client = new QueryClient();
  const candidate = { key: 'PROJ-5011', summary: 'Assigned fixture' };
  const data = { ...dashboard, jira: { ...dashboard.jira, candidates: [candidate] } };

  await renderSidebar('/', data, client);

  const link = screen.getByRole('link', { name: 'Open PROJ-5011: Assigned fixture' });
  const start = button('Start PROJ-5011: Assigned fixture');

  expect(link.getAttribute('href')).toBe('/jira/PROJ-5011');
  expect(link.textContent).toBe('PROJ-5011Assigned fixture');
  expect(link.contains(start)).toBe(false);
  expect(start.contains(link)).toBe(false);

  const mutation = client
    .getMutationCache()
    .build(client, { mutationKey: ['jira-start', candidate.key] });

  mutation.state = { ...mutation.state, status: 'pending' };

  await renderSidebar('/', data, client);

  const busy = button('Start PROJ-5011: Assigned fixture');

  expect(busy.hasAttribute('disabled')).toBe(true);
  expect(
    screen
      .getByRole('link', { name: 'Open PROJ-5011: Assigned fixture' })
      .closest('[aria-busy="true"]')
      ?.contains(busy),
  ).toBe(true);
});

it('remembers the sidebar fold in layout preferences', async () => {
  const state: { current?: ReturnType<typeof useSidebarLayout> } = {};

  const keep = (current: typeof state.current) => (state.current = current);

  const Probe = () => {
    keep(useSidebarLayout());

    return null;
  };

  renderToStaticMarkup(<Probe />);

  if (!state.current) throw new Error('Sidebar layout hook did not render');

  try {
    expect(state.current.collapsed).toBe(false);
    state.current.toggle();
    expect(layout.getState().sidebarCollapsed).toBe(true);
  } finally {
    setFold('sidebarCollapsed', false);
  }
});

it('starts with the navigation expanded', async () => {
  await renderSidebar('/?ticket=PROJ-9');

  expect(button('Collapse sidebar').getAttribute('aria-expanded')).toBe('true');
});

const item = (key: string, status: Ticket['status'], updatedAt: string, kind?: 'chat') =>
  ({ key, status, updatedAt, ...(kind ? { kind } : {}) }) as Ticket;

it('keeps snoozed conversations recoverable when nothing is waiting or working', async () => {
  await renderSidebar('/', {
    ...dashboard,
    tickets: [],
    chats: [
      {
        ...generalTicket,
        key: 'chat-snoozed',
        kind: 'chat',
        summary: 'Snoozed response',
        unseenCompletion: true,
        snoozedUntil: new Date(Date.now() + 60_000).toISOString(),
      },
    ],
  });

  expect(list('Snoozed conversations')).not.toBeNull();
  expect(button('Unsnooze Snoozed response')).toBeTruthy();
  expect(list('Needs you and working')).toBeNull();
});

it('names a ticket’s stage in its row as the workflow names it, never by its id', async () => {
  await renderSidebar('/', {
    ...dashboard,
    tickets: [
      {
        ...generalTicket,
        key: 'PROJ-7',
        kind: 'coding',
        summary: 'Custom stage',
        status: 'running',
        stage: 'stage-k3x9q2ab',
        stages: [{ id: 'stage-k3x9q2ab', name: 'Accessibility review' }],
      },
    ],
  });

  expect(shows('Accessibility review')).toBe(true);
  expect(document.body.innerHTML).not.toContain('stage-k3x9q2ab');
});

const groupedSidebarDashboard = (): Dashboard => {
  const ticket = (key: string, status: Ticket['status']): Ticket => ({
    ...generalTicket,
    key,
    summary: key,
    status,
  });

  const data: Dashboard = {
    ...dashboard,
    projects: [{ path: '/project', name: 'Project' }],
    tickets: [
      ticket('needs-owner', 'approval'),
      ticket('worker', 'running'),
      ticket('pinned-idle', 'stopped'),
    ],
    chats: [
      { ...ticket('finished-chat', 'running'), kind: 'chat', unseenCompletion: true },
      {
        ...ticket('sleeping-chat', 'running'),
        kind: 'chat',
        snoozedUntil: new Date(Date.now() + 3_600_000).toISOString(),
      },
      { ...ticket('recent-chat', 'waiting'), kind: 'chat' },
      { ...ticket('project-chat', 'waiting'), kind: 'chat', repository: '/project' },
    ],
    pins: ['needs-owner', 'worker', 'pinned-idle', 'finished-chat', 'sleeping-chat'].map((key) => ({
      kind: 'item',
      key,
    })),
  };

  return data;
};

it('partitions attention, working, snoozed and pins without losing an unseen completion', async () => {
  const data = groupedSidebarDashboard();
  const groups = sidebarItems(data);

  expect(groups.priority.waiting.map((row) => row.key)).toEqual(['needs-owner', 'finished-chat']);
  expect(groups.priority.working.map((row) => row.key)).toEqual(['worker']);
  expect(groups.priority.snoozed.map((row) => row.key)).toEqual(['sleeping-chat']);
  expect(groups.pins).toEqual([{ kind: 'item', key: 'pinned-idle' }]);

  for (const path of ['/work', '/chat', '/code']) {
    await renderSidebar(path, data);

    for (const key of ['needs-owner', 'worker', 'finished-chat', 'sleeping-chat', 'pinned-idle']) {
      expect(rowsReading(key)).toBe(1);
    }

    expect(list('Needs you')).not.toBeNull();
    expect(list('Working')).not.toBeNull();
    expect(shows('No tickets yet.')).toBe(false);
    expect(
      screen
        .getByRole('grid', { name: 'Pinned' })
        .compareDocumentPosition(screen.getByRole('grid', { name: 'Snoozed conversations' })),
    ).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  }

  await renderSidebar('/work', { ...data, pins: [] });
  expect(within(screen.getByRole('grid', { name: 'Unsorted' })).getAllByRole('row')).toHaveLength(
    1,
  );
  expect(rowsReading('pinned-idle')).toBe(1);

  await renderSidebar('/work', { ...data, pins: [], tickets: data.tickets.slice(0, 2) });
  expect(list('Unsorted')).toBeNull();
});

it('holds the lists back until Needs you has answered, so no chat moves up out of them', async () => {
  const data = groupedSidebarDashboard();

  for (const path of ['/work', '/chat']) {
    await renderSidebar(path, data, new QueryClient(), { answered: false });

    for (const key of ['needs-owner', 'finished-chat', 'recent-chat']) {
      expect(rowsReading(key)).toBe(0);
    }

    expect(screen.getAllByRole('status', { name: /^Loading/ }).length).toBeGreaterThan(0);
  }
});

it('keeps one global search and a filter trigger', async () => {
  await renderSidebar('/chat', dashboard);

  const search = screen.getAllByRole('button', { name: /^Search conversations/ });

  expect(search).toHaveLength(1);
  expect(search[0]?.getAttribute('aria-expanded')).toBe('false');
  expect(button('Filter conversations')).toBeTruthy();
});

it('keeps Jira navigation scoped to the existing owner board list, not global conversations', async () => {
  const client = new QueryClient();

  client.setQueryData(
    [...boardIssuesOptions().queryKey],
    [
      { key: 'PROJ-1', summary: 'Owner board ticket', status: 'In Progress', mine: true },
      { key: 'PROJ-2', summary: 'Another owner', status: 'In Review', mine: false },
    ],
  );

  const fetch = spyOn(globalThis, 'fetch');

  try {
    await renderSidebar(
      '/jira',
      {
        ...groupedSidebarDashboard(),
        jira: { ...dashboard.jira, panel: true },
      },
      client,
    );

    const search = button('Search my Jira tickets');

    expect(shows('Owner board ticket')).toBe(true);
    expect(shows('Another owner')).toBe(false);
    expect(search.getAttribute('aria-expanded')).toBe('false');
    expect(button('Filter my Jira tickets')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Search conversations/ })).toBeNull();
    expect(shows('Find a ticket')).toBe(false);
    expect(screen.getAllByRole('grid', { name: 'Needs you' })).toHaveLength(1);
    expect(rowsReading('needs-owner')).toBe(1);
    expect(rowsReading('finished-chat')).toBe(1);
    expect(screen.getByRole('grid', { name: 'Needs you' }).compareDocumentPosition(search)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
    expect(list('Working')).toBeNull();
    expect(list('Pinned')).toBeNull();
    expect(list('Snoozed conversations')).toBeNull();
    expect(fetch).not.toHaveBeenCalled();
  } finally {
    fetch.mockRestore();
  }
});

it('keeps Bot lists scoped to cron conversations below global attention, without global working or pins', async () => {
  const data = groupedSidebarDashboard();

  await renderSidebar('/bot', {
    ...data,
    chats: [
      ...(data.chats ?? []),
      {
        ...generalTicket,
        key: 'chat-cron',
        kind: 'chat',
        origin: 'cron',
        summary: 'Morning briefing',
        status: 'blocked',
      },
    ],
  });

  const search = button(/^Search cron conversations/);

  expect(list('Needs attention')).toBeNull();
  expect(list('Recent runs')).not.toBeNull();
  expect(rowsReading('Morning briefing')).toBe(1);

  for (const key of ['needs-owner', 'finished-chat']) expect(rowsReading(key)).toBe(1);

  for (const key of ['worker', 'sleeping-chat', 'pinned-idle']) expect(rowsReading(key)).toBe(0);

  expect(screen.getAllByRole('grid', { name: 'Needs you' })).toHaveLength(1);
  expect(screen.getByRole('grid', { name: 'Needs you' }).compareDocumentPosition(search)).toBe(
    Node.DOCUMENT_POSITION_FOLLOWING,
  );
  expect(screen.queryByRole('button', { name: /^Search conversations/ })).toBeNull();
  expect(shows('New cron')).toBe(false);
  expect(shows('Run now')).toBe(false);
});

it('what needs you comes first, longest waiting first, then what works, newest first', () => {
  const dashboard = {
    tickets: [
      item('PROJ-2', 'approval', '2026-10-29T10:00:00Z'),
      item('PROJ-1', 'blocked', '2026-10-29T09:00:00Z'),
      item('PROJ-3', 'waiting', '2026-10-29T11:00:00Z'),
      item('PROJ-4', 'running', '2026-10-29T08:00:00Z'),
      item('PROJ-5', 'completed', '2026-10-29T07:00:00Z'),
    ],
    chats: [
      item('chat-1', 'waiting', '2026-10-29T06:00:00Z', 'chat'),
      item('chat-2', 'running', '2026-10-29T12:00:00Z', 'chat'),
    ],
  } as unknown as Dashboard;

  const { waiting, working } = priorityItems(dashboard);

  expect(waiting.map(({ key }) => key)).toEqual(['PROJ-1', 'PROJ-2', 'PROJ-3']);
  expect(working.map(({ key }) => key)).toEqual(['chat-2', 'PROJ-4']);
});
