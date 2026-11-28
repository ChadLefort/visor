import { expect, it } from 'bun:test';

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
import { DELIVERY_BOARD } from '@visor/shared/jira-panel.fixture';
import { needsYouItems } from '@visor/shared/needs-you';
import { needDismissal } from '@visor/shared/needs-you-dismissals';
import { renderToStaticMarkup } from 'react-dom/server';

import { DevelopmentOverview } from '~/web/dashboard/WorkspaceStatus';
import { DASHBOARD_KEY } from '~/web/data/query-keys';
import { pullsOptions } from '~/web/github/queries';
import { HomeOverview } from '~/web/home/HomeOverview';
import { boardIssuesOptions } from '~/web/jira/queries';
import { dashboard, generalTicket } from '~/web/local-tasks/test-fixtures';
import { DashboardSearchSchema } from '~/web/router/search';
import { SETTINGS_KEY } from '~/web/settings/data';
import { deliverySettingsFixture } from '~/web/settings/fixtures.test-utils';
import { Sidebar } from '~/web/shell/Sidebar';
import { sidebarHandoffIssues, sidebarHandoffPulls } from '~/web/shell/sidebar-routes-data.fixture';
import { cachedNeedsSources, seedNeeds } from '~/web/tickets/needs-backend.fixture';

const data: Dashboard = {
  ...dashboard,
  jira: { ...dashboard.jira, panel: true },
  tickets: [{ ...generalTicket, key: 'local-waiting', summary: 'Waiting run', status: 'blocked' }],
};

const issues = sidebarHandoffIssues.flatMap((issue) =>
  issue.key === 'PROJ-11' ? [{ ...issue, mine: true }] : [],
);

const pulls = { ...sidebarHandoffPulls, authored: [] };

const render = async (dashboard = data) => {
  const client = new QueryClient();

  client.setQueryData(DASHBOARD_KEY, dashboard);
  client.setQueryData(boardIssuesOptions().queryKey, issues);
  client.setQueryData(pullsOptions.queryKey, pulls);
  client.setQueryData(SETTINGS_KEY, deliverySettingsFixture);
  // Needs you as the server would list it, since a static render can't wait for its read.
  await seedNeeds(client, cachedNeedsSources(client));

  const root = createRootRoute({ component: Outlet });

  const index = createRoute({
    getParentRoute: () => root,
    path: '/',
    validateSearch: DashboardSearchSchema,
    component: () => (
      <>
        <Sidebar dashboard={dashboard} selected="" onSelect={() => {}} />
        <main id="home">
          <HomeOverview />
        </main>
        <header id="topbar">
          <DevelopmentOverview dashboard={dashboard} />
        </header>
      </>
    ),
  });

  const router = createRouter({
    routeTree: root.addChildren([index]),
    history: createMemoryHistory({ initialEntries: ['/'] }),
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

// The three places a count shows, read from the page's words rather than its markup.
const counts = (html: string) => {
  const words = html.replaceAll(/<[^>]+>/g, ' ').replaceAll(/\s+/g, ' ');
  const count = (pattern: RegExp) => Number(pattern.exec(words)?.[1]);

  return {
    sidebar: count(/Needs you (\d+)/),
    home: count(/(\d+) things need you/),
    topbar: count(/(\d+) need you/),
  };
};

it('counts the same Needs you in the sidebar, on Home and in the top bar', async () => {
  // The waiting run, the Jira handoff and the review request.
  expect(counts(await render())).toEqual({ sidebar: 3, home: 3, topbar: 3 });
});

it('leaves dismissed rows out of every count', async () => {
  const [handoff] = needsYouItems({ issues, pulls, board: DELIVERY_BOARD, shown: new Set() });

  if (!handoff) throw new Error('No handoff to dismiss.');

  const html = await render({
    ...data,
    needDismissals: [
      {
        ...needDismissal(handoff, 'mute', { now: Date.now(), timeZone: 'UTC' }),
        at: new Date().toISOString(),
      },
    ],
  });

  expect(counts(html)).toEqual({ sidebar: 2, home: 2, topbar: 2 });
  expect(html).toContain('Show dismissed (1)');
});

it('leaves replies that reached the owner on Home Assistant or Discord out of every count', async () => {
  const chat = { ...generalTicket, kind: 'chat', status: 'waiting' } as const;

  const html = await render({
    ...data,
    chats: [
      { ...chat, key: 'chat-mine', summary: 'Plan the week', unseenCompletion: true },
      {
        ...chat,
        key: 'chat-voice',
        summary: 'Kitchen lights',
        origin: 'voice',
        repliedThere: true,
        unseenCompletion: true,
      },
      {
        ...chat,
        key: 'chat-discord',
        summary: 'Thermostat',
        origin: 'discord',
        repliedThere: true,
        question: 'Which room?',
      },
      // The morning report goes to Discord too, and still counts.
      {
        ...chat,
        key: 'chat-cron',
        summary: 'Morning report',
        origin: 'cron',
        unseenCompletion: true,
      },
    ],
  });

  expect(counts(html)).toEqual({ sidebar: 5, home: 5, topbar: 5 });
  expect(html).not.toContain('Show dismissed');
});
