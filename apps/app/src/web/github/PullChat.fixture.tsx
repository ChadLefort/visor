import { type AnyRootRoute, createRoute, Outlet } from '@tanstack/react-router';
import type { ConversationSnapshot } from '@visor/shared/conversation';
import type { Dashboard } from '@visor/shared/dashboard';
import type { GithubPullReview } from '@visor/shared/github';
import type { Ticket } from '@visor/shared/types';
import { ContextMenuProvider } from '@visor/ui/context-menu/ContextMenu';

import { activitySnapshot } from '@/web/conversation/activity-data.fixture';
import { dashboard as baseDashboard, generalTicket } from '@/web/local-tasks/test-fixtures';
import { scrollPull } from '@/web/panels/detail-scroll-data.fixture';
import { DashboardSearchSchema } from '@/web/router/search';
import { SideChat } from '@/web/side-chats/SideChat';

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

const review: GithubPullReview = {
  hotSpots: [
    {
      path: 'db/migrations/0004_users.sql',
      additions: 40,
      deletions: 0,
      commits: 0,
      reasons: ['migration'],
    },
    {
      path: 'src/a.ts',
      additions: 3,
      deletions: 0,
      commits: 4,
      reasons: ['4 commits in six months'],
    },
  ],
  patch,
  truncated: false,
};

const guided: Ticket = {
  ...generalTicket,
  key: 'chat-guided',
  kind: 'chat',
  source: 'local',
  summary: `Guided review of #${pull.number} ${pull.title}`,
  pullRequests: [{ number: pull.number, url: pull.url }],
};

// The scripted answer: the hot spots, each linking into the diff.
const answer = [
  `1. [db/migrations/0004_users.sql:30](/github/${pull.repository}/pull/${pull.number}?tab=files&file=db%2Fmigrations%2F0004_users.sql&line=30) adds a column without a default.`,
  `2. [src/a.ts:2](/github/${pull.repository}/pull/${pull.number}?tab=files&file=src%2Fa.ts&line=2) reads it.`,
].join('\n');

const snapshot: ConversationSnapshot = {
  ...activitySnapshot('waiting', ''),
  ticket: guided,
  messages: [
    { id: 'question', role: 'user', text: guided.summary },
    { id: 'reply', role: 'assistant', text: answer },
  ],
};

/** A request the page made, with its JSON body. */
type PullChatRequest = { method: string; path: string; body?: Record<string, unknown> };

/** The pull request's backend: Guided review starts a chat once, which then shows the answer. */
export const pullChatBackend = ({ archived = false } = {}) => {
  const requests: PullChatRequest[] = [];
  let started = false;

  // An archived guided review is off the dashboard; the archived list finds it by its pull request.
  const archivedPage = (url: URL) =>
    archived && url.searchParams.get('linked') === pull.url
      ? { items: [{ ...guided, archivedAt: '2026-11-01T09:00:00.000Z' }], total: 1 }
      : { items: [], total: 0 };

  const dashboard = (): Dashboard => ({ ...baseDashboard, chats: started ? [guided] : [] });

  const routes: Record<string, () => unknown> = {
    '/api/dashboard': dashboard,
    [base]: () => detail,
    [`${base}/diff`]: () => ({ patch }),
    [`${base}/review`]: () => review,
    [`/api/tickets/${guided.key}`]: () => snapshot,
  };

  const handleRequest = async (request: Request) => {
    const url = new URL(request.url);
    const { pathname } = url;
    const text = await request.text();

    requests.push({
      method: request.method,
      path: pathname,
      body: text ? JSON.parse(text) : undefined,
    });

    if (request.method === 'POST' && pathname === '/api/chats') {
      started = true;

      return Response.json(guided, { status: 201 });
    }

    if (request.method === 'GET' && pathname === '/api/conversations/archived')
      return Response.json(archivedPage(url));

    const route = request.method === 'GET' ? routes[pathname] : undefined;

    return route
      ? Response.json(route())
      : Response.json({ error: 'No live services in this fixture' }, { status: 404 });
  };

  return { handleRequest, requests, dashboard };
};

/** Snapshots stream nowhere here. */
export class QuietEventSource extends EventTarget {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSED = 2;
  readyState = 1;
  close() {}
}

/** The page's context menus, around the routes. */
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

/** The pull request's page, under the app's workspace route. */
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

/** Where the test starts: the pull request's files. */
export const pullChatEntry = `/github/${pull.repository}/pull/${pull.number}?tab=files`;
