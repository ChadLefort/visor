import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import type { Ticket } from '@visor/shared/chats/ticket';
import { generalTicket } from '@visor/shared/home/dashboard.fixture';
import { setKeybindings } from '@visor/ui/keys/keymap';
import { useState } from 'react';
import { createRoot } from 'react-dom/client';

import { NewChat } from '~/web/chats/NewChat';
import { DASHBOARD_KEY, SESSION_KEY } from '~/web/data/query-keys';
import { PreferencesProvider } from '~/web/preferences/PreferencesProvider';
import { DashboardSearchSchema } from '~/web/router/search';

import { fixtureAgent } from '../activity-data.fixture';
import { Composer } from '../composer/Composer';
import { useComposerDraft } from '../composer/useComposerDraft';

// Fixture pages leave out tokens.css, so the touch target their rules read is set here.
document.documentElement.style.setProperty('--touch-target', '44px');

const client = new QueryClient({ defaultOptions: { queries: { enabled: false, retry: false } } });

client.setQueryData(SESSION_KEY, { authenticated: true, owner: { id: 'owner' } });
client.setQueryData(DASHBOARD_KEY, {
  tickets: [],
  jira: { enabled: false, baseline: false },
  capabilities: { chrome: false },
  speech: { hearing: false, speaking: false, listen: false, voice: 'glados' },
});

const ticket: Ticket = {
  ...generalTicket,
  key: 'chat-1',
  kind: 'chat',
  summary: 'Fixture',
  repository: '/project-a',
};

const searches: string[] = [];
const completed: string[] = [];

const fixtureFetch = async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = new URL(
    typeof input === 'string' ? input : input instanceof URL ? input.href : input.url,
    location.origin,
  );

  if (url.pathname === '/api/code/search') {
    searches.push(url.search);
    document.body.dataset.searches = JSON.stringify(searches);

    const q = url.searchParams.get('q') ?? '';
    const directory = url.searchParams.get('folder');
    const delay = q === 'slow' ? 550 : 20;

    await new Promise((resolve) => {
      setTimeout(resolve, delay);
    });
    completed.push(`${directory}:${q}`);
    document.body.dataset.completed = JSON.stringify(completed);

    const prefix = directory === '/project-b' ? 'b' : 'a';

    const paths =
      q === 'none'
        ? []
        : [`${prefix}/${q || 'first'}.ts`, `${prefix}/${q ? `${q}-` : ''}second.ts`];

    return Response.json({
      mode: 'files',
      files: paths.map((path) => ({ path })),
      total: paths.length,
    });
  }

  if (url.pathname === '/api/chats') {
    document.body.dataset.sent = typeof init?.body === 'string' ? init.body : '';
    document.body.dataset.sends = String(Number(document.body.dataset.sends ?? 0) + 1);

    return Response.json(ticket);
  }

  if (url.pathname.endsWith('/messages')) {
    document.body.dataset.sent = typeof init?.body === 'string' ? init.body : '';
    document.body.dataset.sends = String(Number(document.body.dataset.sends ?? 0) + 1);

    return Response.json({ ok: true });
  }

  return Response.json({ error: 'Unexpected fixture request.' }, { status: 404 });
};

window.fetch = Object.assign(fixtureFetch, { preconnect: fetch.preconnect });

const FixtureComposer = ({ folder: directory }: { folder: string }) => {
  const current = { ...ticket, repository: directory };
  const draft = useComposerDraft(current);

  return <Composer ticket={current} agent={fixtureAgent} draft={draft} />;
};

const Fixture = () => {
  const [directory, setDirectory] = useState('/project-a');

  return (
    <QueryClientProvider client={client}>
      <button type="button" onClick={() => setDirectory('/project-b')}>
        Switch directory
      </button>
      <button type="button" onClick={() => setDirectory('/project-a')}>
        Original directory
      </button>
      <button type="button" onClick={() => setKeybindings({ 'picker.close': ['Ctrl+g'] })}>
        Remap close
      </button>
      <button type="button" onClick={() => setDirectory('')}>
        No project
      </button>
      {new URL(location.href).searchParams.has('new') ? (
        <NewChat
          project={directory ? { path: directory, name: directory } : undefined}
          onCreated={(key) => {
            document.body.dataset.created = key;
          }}
        />
      ) : (
        <FixtureComposer folder={directory} />
      )}
    </QueryClientProvider>
  );
};

const root = document.getElementById('root');

const rootRoute = createRootRoute({ validateSearch: DashboardSearchSchema, component: Fixture });
const index = createRoute({ getParentRoute: () => rootRoute, path: '/' });

const router = createRouter({
  routeTree: rootRoute.addChildren([index]),
  history: createMemoryHistory({ initialEntries: ['/'] }),
});

await router.load();

if (root) {
  createRoot(root).render(
    <PreferencesProvider>
      <RouterProvider router={router} />
    </PreferencesProvider>,
  );
}
