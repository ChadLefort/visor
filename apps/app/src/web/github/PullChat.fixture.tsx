import { createRoute, Outlet } from '@tanstack/react-router';
import type { AnyRootRoute } from '@tanstack/react-router';
import type { ConversationSnapshot } from '@visor/shared/chats/conversation';
import type { Ticket } from '@visor/shared/chats/ticket';
import type { GithubPullChat } from '@visor/shared/github/github';
import type { Dashboard } from '@visor/shared/home/dashboard';
import { dashboard as baseDashboard, generalTicket } from '@visor/shared/home/dashboard.fixture';
import { ContextMenuProvider } from '@visor/ui/context-menu/ContextMenu';

import { activitySnapshot } from '~/web/conversation/activity-data.fixture';
import { scrollPull } from '~/web/panels/detail-scroll-data.fixture';
import { DashboardSearchSchema } from '~/web/router/search';
import { SideChat } from '~/web/side-chats/SideChat';

import { PullPage } from './PullPage';

const detail = { ...scrollPull, body: 'Adds email to users.' };
const { pull } = detail;
const base = `/api/github/pulls/${pull.repository}/${pull.number}`;

const file = (path: string, lines: number) =>
  [
    `diff --git a/${path} b/${path}`,
    `--- a/${path}`,
    `+++ b/${path}`,
    `@@ -0,0 +1,${lines} @@`,
    ...Array.from({ length: lines }, (_, index) => `+line ${index + 1}`),
  ].join('\n');

const patch = [file('src/a.ts', 3), file('db/migrations/0004_users.sql', 40)].join('\n');

const chat = (url: URL): GithubPullChat => ({
  content:
    url.searchParams.get('kind') === 'guided'
      ? `Guided review of #${pull.number} ${pull.title}`
      : `About #${pull.number}`,
  context: `The diff:\n\n\`\`\`diff\n${patch}\n\`\`\``,
  folder: '/code/scroll',
});

const guided: Ticket = {
  ...generalTicket,
  key: 'chat-guided',
  kind: 'chat',
  source: 'local',
  summary: 'Migration questions',
  pullRequests: [{ number: pull.number, url: pull.url, guidedReview: true }],
};

const answer = [
  `1. [db/migrations/0004_users.sql:30](/github/${pull.repository}/pull/${pull.number}?tab=files&file=db%2Fmigrations%2F0004_users.sql&line=30) adds a column without a default.`,
  `2. [src/a.ts:2](/github/${pull.repository}/pull/${pull.number}?tab=files&file=src%2Fa.ts&line=2) reads it.`,
].join('\n');

const snapshot: ConversationSnapshot = {
  ...activitySnapshot('waiting', ''),
  ticket: guided,
  messages: [
    { id: 'question', role: 'user', text: `Guided review of #${pull.number} ${pull.title}` },
    { id: 'reply', role: 'assistant', text: answer },
  ],
};

type PullChatRequest = {
  method: string;
  path: string;
  search: string;
  body?: Record<string, unknown>;
};

export const pullChatBackend = ({ archived = false } = {}) => {
  const requests: PullChatRequest[] = [];
  let started = false;

  // An archived guided review is off the dashboard; the archived list finds it by its pull request.
  const archivedPage = (url: URL) =>
    archived && url.searchParams.get('linked') === pull.url
      ? { items: [{ ...guided, archivedAt: '2026-11-01T09:00:00.000Z' }], total: 1 }
      : { items: [], total: 0 };

  const dashboard = (): Dashboard => ({ ...baseDashboard, chats: started ? [guided] : [] });

  const routes: Record<string, (url: URL) => unknown> = {
    '/api/dashboard': dashboard,
    [base]: () => detail,
    [`${base}/diff`]: () => ({ patch }),
    [`${base}/chat`]: chat,
    [`/api/tickets/${guided.key}`]: () => snapshot,
  };

  const handleRequest = async (request: Request) => {
    const url = new URL(request.url);
    const { pathname } = url;
    const text = await request.text();

    requests.push({
      method: request.method,
      path: pathname,
      search: url.search,
      body: text ? JSON.parse(text) : undefined,
    });

    if (request.method === 'POST' && pathname === '/api/chats') {
      started = true;

      return Response.json(guided, { status: 201 });
    }

    if (request.method === 'GET' && pathname === '/api/conversations/archived') {
      return Response.json(archivedPage(url));
    }

    const route = request.method === 'GET' ? routes[pathname] : undefined;

    return route
      ? Response.json(route(url))
      : Response.json({ error: 'No live services in this fixture' }, { status: 404 });
  };

  return { handleRequest, requests, dashboard };
};

export class QuietEventSource extends EventTarget {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSED = 2;
  readyState = 1;
  close() {}
}

export const PullChatRoot = () => (
  <ContextMenuProvider>
    <Outlet />
  </ContextMenuProvider>
);

// The workspace keeps the side chat over whichever page is open, as the app does.
const Workspace = () => (
  <>
    <Outlet />
    <SideChat />
  </>
);

export const pullChatRoutes = (root: AnyRootRoute) => {
  const workspace = createRoute({
    getParentRoute: () => root,
    id: '_workspace',
    validateSearch: DashboardSearchSchema,
    component: Workspace,
  });

  return [
    workspace.addChildren([
      createRoute({
        getParentRoute: () => workspace,
        path: '/github/$owner/$repo/pull/$number',
        component: PullPage,
      }),
    ]),
  ];
};

export const pullChatEntry = `/github/${pull.repository}/pull/${pull.number}?tab=files`;
