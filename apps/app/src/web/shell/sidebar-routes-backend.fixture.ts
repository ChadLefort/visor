import { archivedBackend } from '@/web/archive/archived-backend.fixture';

import {
  sidebarArchived,
  sidebarLinkedItems,
  sidebarRouteDashboard,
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

/**
 * The backend behind the sidebar routes page for `query`'s options: it renames chats, archives,
 * keeps dismissals and lists linked instances, recording what each save asked for.
 */
export const sidebarRoutesBackend = (query = '') => {
  const params = new URLSearchParams(query);
  const titles = new Map<string, string>();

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

    if (request.method === 'GET' && path === '/api/link/now')
      return Response.json(params.has('empty') ? [] : sidebarLinkedItems);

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
