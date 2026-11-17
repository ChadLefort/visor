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
import type { ConversationSnapshot } from '@visor/shared/conversation';
import type { Dashboard } from '@visor/shared/dashboard';
import type { Ticket } from '@visor/shared/types';
import { renderToStaticMarkup } from 'react-dom/server';

import { DASHBOARD_KEY, SESSION_KEY, snapshotKey } from '@/web/data/query-keys';
import { dashboard, generalTicket } from '@/web/local-tasks/test-fixtures';
import { DashboardSearchSchema } from '@/web/router/search';
import { SETTINGS_KEY } from '@/web/settings/data';
import { settingsFixture } from '@/web/settings/fixtures.test-utils';
import { preloadRun } from '@/web/views/preload';

import { App } from './App';

const snapshot: ConversationSnapshot = {
  ticket: generalTicket,
  agent: {
    model: {
      provider: 'fixture',
      id: 'fixture',
      name: 'Fixture',
      contextWindow: 10000,
      thinkingLevels: [],
    },
    thinkingLevel: 'off',
    fast: false,
    context: { tokens: 0, window: 10000, estimated: false },
    quota: { reason: 'Fixture' },
  },
  messages: [],
  partial: '',
  tools: [],
  pending: [],
  usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0, models: [] },
};

const renderApp = async (path: string, ticket?: Ticket, sidebar?: Dashboard['sidebar']) => {
  const client = new QueryClient({
    defaultOptions: { queries: { staleTime: Infinity, retry: false } },
  });

  client.setQueryData(SESSION_KEY, {
    authenticated: true,
    requiresAuth: true,
    owner: { id: 'owner-1', username: 'owner', name: 'Owner' },
  });
  client.setQueryData(DASHBOARD_KEY, {
    ...dashboard,
    tickets: ticket ? [ticket] : [],
    ...(sidebar ? { sidebar } : {}),
  });
  client.setQueryData(SETTINGS_KEY, settingsFixture);

  if (ticket) client.setQueryData(snapshotKey(ticket.key), { ...snapshot, ticket });

  const root = createRootRoute({ component: Outlet });

  const workspace = createRoute({
    getParentRoute: () => root,
    id: '_workspace',
    validateSearch: DashboardSearchSchema,
    component: App,
  });

  // As the real routes do, so a conversation's code is here before the workspace renders.
  const views = [
    createRoute({ getParentRoute: () => workspace, path: '/development', loader: preloadRun }),
    createRoute({ getParentRoute: () => workspace, path: '/development/$key', loader: preloadRun }),
    createRoute({ getParentRoute: () => workspace, path: '/board' }),
  ];

  const router = createRouter({
    routeTree: root.addChildren([workspace.addChildren(views)]),
    history: createMemoryHistory({ initialEntries: [path] }),
  });

  await router.load();

  try {
    return renderToStaticMarkup(
      <QueryClientProvider client={client}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    );
  } finally {
    client.clear();
  }
};

// What's inside the div whose opening tag holds `marker`, up to its own closing tag.
const insideDiv = (html: string, marker: string) => {
  const start = html.lastIndexOf('<div', html.indexOf(marker));
  let depth = 0;

  for (const tag of html.slice(start).matchAll(/<div[\s>]|<\/div>/g)) {
    depth += tag[0] === '</div>' ? -1 : 1;

    if (depth === 0) return html.slice(html.indexOf('>', start) + 1, start + tag.index);
  }

  return undefined;
};

it('selects board, conversation and focus views without applying focus mode to the board', async () => {
  const board = await renderApp('/board?zen=true');

  expect(board).toContain('class="main-content main-content-board"');
  expect(board).toContain('Opening the board');
  expect(board).not.toContain('app-shell zen-mode');

  const conversation = await renderApp('/development');

  expect(conversation).toContain('class="main-content"');
  expect(conversation).not.toContain('main-content-board');

  const focus = await renderApp('/development?zen=true');

  expect(focus).toContain('app-shell zen-mode');
  expect(focus).not.toContain('main-content-board');
  expect(focus).toContain('aria-label="Exit focus conversation"');
  expect(focus).toContain('aria-label="Tickets"');
  expect(focus).not.toContain('class="conversation-panel"');

  const unknown = await renderApp('/development/MISSING-1?zen=true');

  expect(unknown).toContain('Opening MISSING-1');
  expect(unknown).toContain('aria-label="Exit focus conversation"');
  expect(unknown).toContain('aria-label="Tickets"');
});

it('orders conversation tools before details and focus, with More last in normal and focus views', async () => {
  const customElements = Object.getOwnPropertyDescriptor(globalThis, 'customElements');

  Object.defineProperty(globalThis, 'customElements', {
    configurable: true,
    value: { get: (name: string) => name === 'electrobun-webview' },
  });

  try {
    for (const kind of ['coding', 'chat', 'general'] as const) {
      const ticket: Ticket = {
        ...generalTicket,
        kind,
        repository: kind === 'general' ? undefined : '/fixture/repository',
      };

      for (const zen of [false, true]) {
        const html = await renderApp(`/development/${ticket.key}?zen=${zen}`, ticket);

        const toolbar = insideDiv(html, 'aria-label="Conversation controls"');

        const labels = Array.from(
          toolbar?.matchAll(/aria-label="([^"]+)"/g) ?? [],
          (match) => match[1],
        );

        const expected = [
          'Show terminal',
          'Open browser',
          'Open device',
          zen ? 'Show run details' : 'Hide run details',
          zen ? 'Exit focus conversation' : 'Focus conversation',
          'More conversation actions',
        ];

        if (kind !== 'general') expected.unshift('View diff', 'Browse code');

        if (kind !== 'chat') expected.unshift('Workflow mode: Manual');

        expect(labels).toEqual(expected);
      }
    }
  } finally {
    if (customElements) Object.defineProperty(globalThis, 'customElements', customElements);
    else Reflect.deleteProperty(globalThis, 'customElements');
  }
});

it('leaves the retired Board off the rail, while its page still opens with the rail beside it', async () => {
  for (const path of ['/development', '/board']) {
    const html = await renderApp(path);

    expect(html).toContain('aria-label="Workspace views"');
    expect(html).toContain('>Development</span>');
    expect(html).not.toContain('>Board</span>');
  }
});

it('opens the retired Board at its address for an owner who turned it off before it retired', async () => {
  const html = await renderApp('/board', undefined, { off: ['board'] });

  expect(html).toContain('Moving a card never starts work.');
  expect(html).not.toContain('Turned off in Settings, Sidebar');
});
