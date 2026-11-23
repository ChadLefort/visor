import { DEFAULT_JIRA_BOARD } from '@visor/shared/jira-panel';
import type { NeedDismissal } from '@visor/shared/needs-you-dismissals';

import { archivedBackend } from '@/web/archive/archived-backend.fixture';
import { deliverySettingsFixture, settingsFixture } from '@/web/settings/fixtures.test-utils';
import { answerNeeds } from '@/web/tickets/needs-backend.fixture';

import {
  sidebarArchived,
  sidebarHandoffPulls,
  sidebarLinkedNow,
  sidebarRouteDashboard,
  sidebarRouteIssues,
  sidebarRoutesData,
  staleDismissal,
} from './sidebar-routes-data.fixture';

const TITLE = /^\/api\/tickets\/([^/]+)\/title$/;

// The dashboard as the backend reads it back once chats are renamed.
const renamedDashboard = (titles: ReadonlyMap<string, string>) => ({
  ...sidebarRouteDashboard,
  chats: sidebarRouteDashboard.chats?.map((chat) => ({
    ...chat,
    summary: titles.get(chat.key) ?? chat.summary,
  })),
});

type Held = {
  /** Answers the dashboard, as `query` shapes it, once this settles, for a page that reads it. */
  held?: Promise<void>;
  /** Answers the linked instances once this settles. */
  linkedHeld?: Promise<void>;
};

/**
 * The backend behind the sidebar routes page for `query`'s options: it renames chats, archives,
 * keeps dismissals and lists linked instances, recording what each save asked for.
 */
export const sidebarRoutesBackend = (query = '', { held, linkedHeld }: Held = {}) => {
  const params = new URLSearchParams(query);
  const titles = new Map<string, string>();

  // Read once, as a calendar row's id carries its time and Needs you's stream reads every tick.
  const data = sidebarRoutesData(params);

  const archived = archivedBackend(sidebarArchived(params), {
    open: sidebarRouteDashboard.chats,
    moreFails: () => params.has('moreFails'),
  });

  // The backend's dismissals, kept as `/api/needs/dismissals` keeps them.
  let dismissals: Record<string, unknown>[] = params.has('stale') ? [staleDismissal] : [];
  const dismissalRequests: { add?: { key: string }[]; remove?: string[] }[] = [];

  const handleRequest = async (request: Request) => {
    const path = new URL(request.url).pathname;
    const state = params.get('codeState');

    if (request.method === 'POST' && path === '/api/needs/dismissals') {
      const body = (await request.json()) as { add?: { key: string }[]; remove?: string[] };
      const { add = [], remove = [] } = body;

      dismissalRequests.push(body);

      if (params.has('dismissFails'))
        return Response.json({ error: "Couldn't save the dismissal." }, { status: 500 });

      const at = new Date().toISOString();
      const changed = new Set([...remove, ...add.map((item) => item.key)]);

      dismissals = [
        ...add.map((item) => ({ ...item, at })),
        ...dismissals.filter((item) => !changed.has(String(item.key))),
      ];

      return Response.json(dismissals);
    }

    const archive = archived.handle(request);

    if (archive) return archive;

    if (
      (state === 'folders-loading' && path === '/api/code/folders') ||
      (state === 'tree-loading' && path === '/api/code/tree')
    )
      return new Promise<Response>(() => {});

    const renamed = request.method === 'POST' ? TITLE.exec(path)?.[1] : undefined;

    if (renamed)
      return request.json().then(({ title }: { title: string }) => {
        titles.set(renamed, title);

        return Response.json(renamedDashboard(titles).chats?.find((chat) => chat.key === renamed));
      });

    if (request.method === 'GET' && path === '/api/dashboard' && titles.size)
      return Response.json(renamedDashboard(titles));

    if (request.method === 'GET' && path === '/api/dashboard' && held)
      return held.then(() => Response.json(data));

    if (request.method === 'GET' && path === '/api/link/now')
      return (linkedHeld ?? Promise.resolve()).then(() =>
        Response.json(params.has('empty') ? [] : sidebarLinkedNow),
      );

    // Needs you's read of the linked instances lands with the page's own; until then it answers as
    // loading, as the server does.
    const needs = await answerNeeds(request, () => ({
      dashboard: {
        ...(titles.size ? renamedDashboard(titles) : data),
        needDismissals: dismissals as NeedDismissal[],
      },
      linked: (linkedHeld ?? Promise.resolve()).then(() =>
        params.has('empty') ? [] : sidebarLinkedNow,
      ),
      issues: sidebarRouteIssues(params),
      ...(params.has('handoffs')
        ? { pulls: sidebarHandoffPulls, board: deliverySettingsFixture.settings.jiraBoard }
        : { board: DEFAULT_JIRA_BOARD }),
    }));

    if (needs) return needs;

    // A project's edit page reads the workflows it can pick from.
    if (request.method === 'GET' && path === '/api/settings') return Response.json(settingsFixture);

    if (path.startsWith('/api/'))
      return Response.json({ error: 'No live services in this fixture' }, { status: 404 });
  };

  return {
    handleRequest,
    titles,
    archiveRequests: archived.requests,
    dismissals: () => dismissals,
    dismissalRequests,
  };
};
