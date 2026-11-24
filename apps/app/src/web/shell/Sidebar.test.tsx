import { expect, it, spyOn } from 'bun:test';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from '@tanstack/react-router';
import type { Dashboard } from '@visor/shared/dashboard';
import type { JiraBoard } from '@visor/shared/jira-panel';
import { priorityItems } from '@visor/shared/priority';
import type { Ticket } from '@visor/shared/types';
import { renderToStaticMarkup } from 'react-dom/server';

import { DASHBOARD_KEY } from '@/web/data/query-keys';
import { boardIssuesOptions } from '@/web/jira/queries';
import { dashboard, generalTicket } from '@/web/local-tasks/test-fixtures';
import { layout, setFold } from '@/web/preferences/layout';
import { DashboardSearchSchema } from '@/web/router/search';
import { SETTINGS_KEY } from '@/web/settings/data';
import { settingsFixture } from '@/web/settings/fixtures.test-utils';
import { sidebarItems } from '@/web/tickets/filters';
import { cachedNeedsSources, seedNeeds } from '@/web/tickets/needs-backend.fixture';
import { todo as todoFixture } from '@/web/todos/todo.fixture';

import { Sidebar } from './Sidebar';
import { useSidebarLayout } from './useSidebarLayout';

const renderSidebar = async (
  entry: string,
  data?: Dashboard,
  client = new QueryClient(),
  { answered = true } = {},
) => {
  // The rail and the view's lists read which views are offered from the dashboard's own query.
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

  const html = renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );

  client.clear();

  return html;
};

it('uses the shared sidebar density from the dashboard', async () => {
  const appearance = { theme: 'one-dark', custom: [], sidebarDensity: 'compact' } as const;

  const compact = await renderSidebar('/', {
    ...dashboard,
    appearance: { ...appearance, custom: [] },
  });

  const comfortable = await renderSidebar('/', {
    ...dashboard,
    appearance: { ...appearance, custom: [], sidebarDensity: 'comfortable' },
  });

  expect(compact).toContain('data-cards="compact"');
  expect(comfortable).not.toContain('data-cards="compact"');
});

it("counts the todos due today on the rail's Todos button", async () => {
  const day = 86_400_000;

  const todo = (id: number, dueAt?: number) => ({
    ...todoFixture,
    id: `todo-${id}2345678-1234-4234-8234-123456789abc`,
    ...(dueAt === undefined ? {} : { dueAt: new Date(dueAt).toISOString() }),
  });

  const html = await renderSidebar('/', {
    ...dashboard,
    todos: [todo(1, Date.now() - day), todo(2, Date.now()), todo(3), todo(4, Date.now() + 3 * day)],
  });

  expect(html).toContain('aria-label="Todos, 2 due today"');
  expect(html).toContain('aria-hidden="true">2</b>');
  expect(html).toContain('aria-label="Development"');

  const none = await renderSidebar('/', { ...dashboard, todos: [todo(3)] });

  expect(none).toContain('aria-label="Todos"');
  expect(none).not.toContain('workspace-nav-count');

  const many = await renderSidebar('/', {
    ...dashboard,
    todos: Array.from({ length: 120 }, (_, index) => todo(index + 10, Date.now() - day)),
  });

  // Three digits would cover the icon, so the badge stops at 99; the label keeps the number.
  expect(many).toContain('aria-label="Todos, 120 due today"');
  expect(many).toContain('aria-hidden="true">99+</b>');
});

it('offers explicit refresh with automatic intake off and makes no network request on render', async () => {
  const fetch = spyOn(globalThis, 'fetch');

  try {
    const html = await renderSidebar('/', {
      ...dashboard,
      jira: {
        enabled: false,
        baseline: false,
        candidates: [{ key: 'PROJ-5011', summary: 'Assigned fixture' }],
      },
    });

    expect(html).toContain('aria-label="Visor home"');
    expect(html).toContain('aria-label="Refresh assigned tickets"');

    const heading = html.slice(
      html.indexOf('class="ticket-heading"'),
      html.indexOf('class="ticket-section"'),
    );

    expect(heading).toContain('aria-label="Refresh assigned tickets"');
    expect(html).not.toContain('>Refresh assigned tickets</button>');
    expect(html).toContain('Start PROJ-5011: Assigned fixture');
    // The heading folds the section away.
    expect(html).toMatch(/class="jira-candidates-heading"><button[^>]*aria-expanded="true"/);
    expect(html).toContain('Assigned</button></h2>');
    expect(fetch).not.toHaveBeenCalled();
  } finally {
    fetch.mockRestore();
  }
});

it('uses manually refreshed candidates even without a watcher baseline and excludes admitted tickets', async () => {
  const client = new QueryClient();

  client.setQueryData(
    ['jira-assigned'],
    [
      { key: 'PROJ-5011', summary: 'Fresh assigned fixture' },
      { key: 'PROJ-5012', summary: 'Already started fixture' },
    ],
  );

  const html = await renderSidebar(
    '/',
    {
      ...dashboard,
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
    },
    client,
  );

  expect(html).toContain('Start PROJ-5011: Fresh assigned fixture');
  expect(html).not.toContain('Start PROJ-5012');
});

it("shows the server's newer poll over an older manual refresh", async () => {
  const client = new QueryClient();
  const refreshedAt = Date.parse('2026-05-01T10:00:00.000Z');

  client.setQueryData(['jira-assigned'], [{ key: 'PROJ-5011', summary: 'Refreshed fixture' }], {
    updatedAt: refreshedAt,
  });

  const jira = {
    enabled: true,
    baseline: true,
    candidates: [{ key: 'PROJ-5013', summary: 'Newly assigned fixture' }],
  };

  const newer = await renderSidebar(
    '/',
    { ...dashboard, jira: { ...jira, lastPoll: '2026-05-01T10:05:00.000Z' } },
    client,
  );

  expect(newer).toContain('Start PROJ-5013: Newly assigned fixture');
  expect(newer).not.toContain('Start PROJ-5011');

  client.setQueryData(['jira-assigned'], [{ key: 'PROJ-5011', summary: 'Refreshed fixture' }], {
    updatedAt: refreshedAt,
  });

  const older = await renderSidebar(
    '/',
    { ...dashboard, jira: { ...jira, lastPoll: '2026-05-01T09:55:00.000Z' } },
    client,
  );

  expect(older).toContain('Start PROJ-5011: Refreshed fixture');

  client.setQueryData(['jira-assigned'], [{ key: 'PROJ-5011', summary: 'Refreshed fixture' }], {
    updatedAt: refreshedAt,
  });

  const failing = await renderSidebar(
    '/',
    {
      ...dashboard,
      jira: { ...jira, lastPoll: '2026-05-01T10:05:00.000Z', error: 'Jira polling failed.' },
    },
    client,
  );

  expect(failing).toContain('Start PROJ-5011: Refreshed fixture');
});

it('shows loading, empty, and actionable failure states for manual refresh', async () => {
  const loading = new QueryClient();

  loading
    .getQueryCache()
    .build(loading, { queryKey: ['jira-assigned'] })
    .setState({ fetchStatus: 'fetching' });
  expect(await renderSidebar('/', dashboard, loading)).toContain(
    'aria-label="Refreshing assigned tickets"',
  );

  const empty = new QueryClient();

  empty.setQueryData(['jira-assigned'], []);
  expect(await renderSidebar('/', dashboard, empty)).toContain(
    'No unstarted tickets assigned to you in In Progress. Move one there in Jira, then refresh.',
  );

  const failed = new QueryClient();

  failed
    .getQueryCache()
    .build(failed, { queryKey: ['jira-assigned'] })
    .setState({ error: new Error('Check Jira CLI sign-in and try again.'), status: 'error' });

  const html = await renderSidebar('/', dashboard, failed);

  expect(html).toMatch(/role="alert"[^>]*>[^<]*Check Jira CLI sign-in and try again\./);
  expect(html).toContain('Refresh assigned tickets');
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

  const render = (jira: Dashboard['jira']) => {
    const client = new QueryClient();

    client.setQueryData(SETTINGS_KEY, {
      ...settingsFixture,
      settings: { ...settingsFixture.settings, jiraBoard: board },
    });

    return renderSidebar('/', { ...dashboard, jira }, client);
  };

  const polled = { enabled: true, baseline: true, lastPoll: '2026-11-15T10:00:00.000Z' };

  expect(await render({ ...polled, candidates: [] })).toContain(
    'No unstarted tickets assigned to you in Developing. Move one there in Jira, then refresh.',
  );
  // A failed poll, or none yet, hasn't read Jira, so it can't say nothing's there.
  expect(await render({ ...polled, candidates: [], error: 'Jira polling failed.' })).not.toContain(
    'No unstarted tickets',
  );
  expect(await render({ enabled: true, baseline: false })).not.toContain('No unstarted tickets');
});

it('opens an assigned Jira item independently of its explicit Start button and shares pending state', async () => {
  const client = new QueryClient();
  const candidate = { key: 'PROJ-5011', summary: 'Assigned fixture' };
  const data = { ...dashboard, jira: { ...dashboard.jira, candidates: [candidate] } };
  const html = await renderSidebar('/', data, client);
  const ready = html.slice(html.indexOf('<div class="ticket-item jira-candidate"'));
  const link = ready.slice(ready.indexOf('<a '), ready.indexOf('</a>') + 4);
  const start = ready.slice(ready.lastIndexOf('<button', ready.indexOf('ticket-start')));
  const button = start.slice(0, start.indexOf('</button>') + 9);

  expect(link).toContain('href="/jira/PROJ-5011"');
  expect(link).toContain('aria-label="Open PROJ-5011: Assigned fixture"');
  expect(link).toContain('PROJ-5011</span>');
  expect(link).toContain('Assigned fixture</span>');
  expect(link).not.toContain('<button');
  expect(button).toContain('aria-label="Start PROJ-5011: Assigned fixture"');
  expect(button).not.toContain('<a ');

  const mutation = client
    .getMutationCache()
    .build(client, { mutationKey: ['jira-start', candidate.key] });

  mutation.state = { ...mutation.state, status: 'pending' };

  const pending = await renderSidebar('/', data, client);

  expect(pending).toContain('disabled=""');
  expect(pending).toContain('aria-busy="true"');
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

it('defaults invalid and absent preferences to expanded navigation', async () => {
  for (const entry of ['/?ticket=PROJ-9']) {
    const html = await renderSidebar(entry);

    expect(html).toContain('data-collapsed="false"');
    expect(html).toContain('aria-label="Collapse sidebar"');
    expect(html).toContain('aria-expanded="true"');
  }
});

const item = (key: string, status: Ticket['status'], updatedAt: string, kind?: 'chat') =>
  ({ key, status, updatedAt, ...(kind ? { kind } : {}) }) as Ticket;

it('keeps snoozed conversations recoverable when nothing is waiting or working', async () => {
  const html = await renderSidebar('/', {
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

  expect(html).toContain('aria-label="Snoozed conversations"');
  expect(html).toContain('aria-label="Unsnooze Snoozed response"');
  expect(html).not.toContain('aria-label="Needs you and working"');
});

it('names a ticket’s stage in its row as the workflow names it, never by its id', async () => {
  const html = await renderSidebar('/', {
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

  expect(html).toContain('Accessibility review');
  expect(html).not.toContain('stage-k3x9q2ab');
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
        snoozedUntil: new Date(Date.now() + 3600_000).toISOString(),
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

  for (const path of ['/development', '/chat', '/projects', '/code']) {
    const html = await renderSidebar(path, data);

    for (const key of ['needs-owner', 'worker', 'finished-chat', 'sleeping-chat', 'pinned-idle']) {
      expect(html.match(new RegExp(`class="ticket-summary">${key}</span>`, 'g'))).toHaveLength(1);
    }

    expect(html).toContain('aria-label="Needs you"');
    expect(html).toContain('aria-label="Working"');
    expect(html).not.toContain('No tickets yet.');
    expect(html.indexOf('aria-label="Snoozed conversations"')).toBeGreaterThan(
      html.indexOf('aria-label="Pinned"'),
    );
  }

  const onlyPriority = await renderSidebar('/development', {
    ...data,
    pins: [],
    tickets: data.tickets.slice(0, 2),
  });

  expect(onlyPriority).toContain('No other tickets.');
  expect(onlyPriority).not.toContain('No tickets yet.');
});

it('holds the lists back until Needs you has answered, so no chat moves up out of them', async () => {
  const data = groupedSidebarDashboard();

  for (const path of ['/development', '/chat']) {
    const html = await renderSidebar(path, data, new QueryClient(), { answered: false });

    for (const key of ['needs-owner', 'finished-chat', 'recent-chat'])
      expect(html).not.toContain(`class="ticket-summary">${key}</span>`);

    expect(html).toContain('aria-label="Loading');
  }
});

it('keeps one global search and a filter trigger', async () => {
  const html = await renderSidebar('/chat', dashboard);

  expect(html.match(/aria-label="Search conversations" aria-expanded="false"/g)).toHaveLength(1);
  expect(html).not.toContain('aria-label="Search conversations on this instance"');
  expect(html).toContain('aria-label="Filter conversations"');
  expect(html).not.toContain('class="filter-chips');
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
    const html = await renderSidebar(
      '/jira',
      {
        ...groupedSidebarDashboard(),
        jira: { ...dashboard.jira, panel: true },
      },
      client,
    );

    expect(html).toContain('Owner board ticket');
    expect(html).not.toContain('Another owner');
    expect(html).toContain('aria-label="Search my Jira tickets" aria-expanded="false"');
    expect(html).toContain('aria-label="Filter my Jira tickets"');
    expect(html).not.toContain('Search conversations');
    expect(html).not.toContain('Find a ticket');
    expect(html).not.toContain('class="filter-chips');
    expect(html.match(/aria-label="Needs you"/g)).toHaveLength(1);
    expect(html).toContain('class="ticket-summary">needs-owner</span>');
    expect(html).toContain('class="ticket-summary">finished-chat</span>');
    expect(html.indexOf('aria-label="Needs you"')).toBeLessThan(
      html.indexOf('aria-label="Search my Jira tickets"'),
    );
    expect(html).not.toMatch(/<nav[^>]*aria-label="Working"/);
    expect(html).not.toContain('aria-label="Pinned"');
    expect(html).not.toContain('aria-label="Snoozed conversations"');
    expect(fetch).not.toHaveBeenCalled();
  } finally {
    fetch.mockRestore();
  }
});

it('keeps Bot lists scoped to cron conversations below global attention, without global working or pins', async () => {
  const data = groupedSidebarDashboard();

  const html = await renderSidebar('/bot', {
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

  expect(html).toContain('Search cron conversations');
  expect(html).not.toContain('aria-label="Needs attention"');
  expect(html).toContain('aria-label="Recent runs"');
  expect(html.match(/class="ticket-summary"[^>]*>Morning briefing<\/span>/g)).toHaveLength(1);

  for (const key of ['needs-owner', 'finished-chat']) {
    expect(html.match(new RegExp(`class="ticket-summary">${key}</span>`, 'g'))).toHaveLength(1);
  }

  for (const key of ['worker', 'sleeping-chat', 'pinned-idle']) {
    expect(html).not.toContain(`class="ticket-summary">${key}</span>`);
  }

  expect(html.match(/aria-label="Needs you"/g)).toHaveLength(1);
  expect(html.indexOf('aria-label="Needs you"')).toBeLessThan(
    html.indexOf('aria-label="Search cron conversations"'),
  );
  expect(html).not.toContain('Search conversations');
  expect(html).not.toContain('New cron');
  expect(html).not.toContain('Run now');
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
    // A chat that's waiting has answered; it only needs you when it's blocked or asks to approve.
    chats: [
      item('chat-1', 'waiting', '2026-10-29T06:00:00Z', 'chat'),
      item('chat-2', 'running', '2026-10-29T12:00:00Z', 'chat'),
    ],
  } as unknown as Dashboard;

  const { waiting, working } = priorityItems(dashboard);

  expect(waiting.map(({ key }) => key)).toEqual(['PROJ-1', 'PROJ-2', 'PROJ-3']);
  expect(working.map(({ key }) => key)).toEqual(['chat-2', 'PROJ-4']);
});
