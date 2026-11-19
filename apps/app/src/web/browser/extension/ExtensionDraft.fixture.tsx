import { QueryClient, QueryClientProvider, useQueryClient } from '@tanstack/react-query';
import {
  type AnyRootRoute,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
  useNavigate,
} from '@tanstack/react-router';
import type { AgentStatus } from '@visor/shared/conversation';
import type { Ticket } from '@visor/shared/types';
import { Button } from '@visor/ui/controls';
import { useState } from 'react';
import { createRoot } from 'react-dom/client';

import { fakeDesktopBridge } from '@/desktop/bridge.fixture';
import { addPick, pendingPicks } from '@/web/browser/picks';
import { Composer } from '@/web/conversation/composer/Composer';
import { useComposerDraft } from '@/web/conversation/composer/useComposerDraft';
import { QuoteProvider } from '@/web/conversation/QuoteContext';
import { DASHBOARD_KEY, EXTENSION_PAIRINGS_KEY, SESSION_KEY } from '@/web/data/query-keys';
import { PreferencesProvider } from '@/web/preferences/PreferencesProvider';
import { DashboardSearchSchema } from '@/web/router/search';
import { SETTINGS_KEY } from '@/web/settings/data';

import { extensionPick, extensionTicket as ticket } from './extension-draft.fixture';
import { ExtensionReceiver } from './ExtensionReceiver';
import { BrowserExtensionSettings } from './settings/BrowserExtensionSettings';

// Fixture pages leave out tokens.css, so the touch target their rules read is set here.
document.documentElement.style.setProperty('--touch-target', '44px');

/** The desktop window's bridge, naming this instance as the extension's popup lists it. */
export const extensionDraftDesktop = () =>
  fakeDesktopBridge({
    instances: [{ name: 'Fixture Visor', url: location.origin, color: '#4ec9b0', icon: 'laptop' }],
  });

const SIGNED_IN = { authenticated: true, owner: { id: 'fixture-owner' } };
const SIGNED_OUT = { authenticated: false, owner: null };

/**
 * The window's cache: everything but the extension's own reads is seeded rather than fetched.
 * Signed out, the dashboard isn't seeded and fetches when asked, as in the app.
 */
export const extensionDraftClient = (signedOut: boolean) => {
  const client = new QueryClient({
    defaultOptions: { queries: { enabled: false, retry: false, staleTime: Infinity } },
  });

  client.setQueryDefaults(['browser-extension'], { enabled: true });
  client.setQueryData(SETTINGS_KEY, {
    settings: {
      instanceName: 'Fixture Visor',
      instanceColor: '#4ec9b0',
      instanceIcon: 'laptop',
      instances: [],
      privateField: 'never export settings',
    },
  });

  if (signedOut) {
    client.setQueryData(SESSION_KEY, SIGNED_OUT);
    client.setQueryDefaults(DASHBOARD_KEY, { enabled: true });
  } else {
    client.setQueryData(SESSION_KEY, SIGNED_IN);
    client.setQueryData(DASHBOARD_KEY, {
      tickets: [],
      chats: [ticket],
      jira: { enabled: false, baseline: false },
      capabilities: { chrome: false },
      speech: { hearing: false, speaking: false, listen: false, voice: 'glados' },
    });
  }

  return client;
};

/** What the dashboard's stream does when an extension's paired or let go. */
export const pairingsChanged = (client: QueryClient) =>
  client
    .cancelQueries({ queryKey: EXTENSION_PAIRINGS_KEY })
    .then(() => client.invalidateQueries({ queryKey: EXTENSION_PAIRINGS_KEY }));

/**
 * The requests the window makes that the extension's backend doesn't answer. Messages it sends
 * wait for `completeSend`, so a test can act while one is in flight.
 */
export const extensionDraftRequests = () => {
  const requests: string[] = [];
  const sends: unknown[] = [];
  const sendBodies: string[] = [];
  const sendMethods: string[] = [];
  let completeSend: ((status: number) => void) | undefined;

  const answer = async (request: Request) => {
    const path = new URL(request.url).pathname;

    if (!path.endsWith('/messages'))
      return Response.json({ error: 'No backend in this fixture.' }, { status: 404 });

    const body = await request.text();

    sendMethods.push(request.method);
    sends.push(JSON.parse(body));
    sendBodies.push(body);

    return new Promise<Response>((resolve) => {
      completeSend = (status) =>
        resolve(
          Response.json(
            status === 200 ? { ok: true } : { error: 'Fixture response lost after acceptance.' },
            { status },
          ),
        );
    });
  };

  return {
    requests,
    sends,
    sendBodies,
    sendMethods,
    answer,
    completeSend: (status = 200) => {
      if (!completeSend) throw new Error('No pending fixture send.');

      completeSend(status);
      completeSend = undefined;
    },
  };
};

const agent: AgentStatus = {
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
};

const FixtureComposer = ({ current }: { current: Ticket }) => {
  const draft = useComposerDraft(current);

  return (
    <>
      <Button
        data-seed
        onPress={() => {
          draft.changeContent('Keep my unsent draft.');
          addPick(current.key, extensionPick('existing'));
        }}
      >
        Seed draft
      </Button>
      <output data-authenticated={draft.authenticated} />
      <Composer ticket={current} agent={agent} draft={draft} />
    </>
  );
};

const WorkspaceFixture = () => {
  const [current, setCurrent] = useState(ticket);

  return (
    <>
      <Button
        data-navigate
        onPress={() => setCurrent({ ...ticket, key: 'chat-next', summary: 'Next conversation' })}
      >
        Next conversation
      </Button>
      <div className="conversation-panel" data-conversation-panel>
        <QuoteProvider>
          <FixtureComposer current={current} />
        </QuoteProvider>
      </div>
    </>
  );
};

/** A desktop window: the receiver every page mounts, and a workspace unless it's signed out. */
export const ExtensionDraftWindow = ({ signedOut }: { signedOut: boolean }) => {
  const client = useQueryClient();
  const navigate = useNavigate();
  const [mounted, setMounted] = useState(true);

  return (
    <>
      {mounted && <ExtensionReceiver />}
      <Button data-signout onPress={() => client.setQueryData(SESSION_KEY, SIGNED_OUT)}>
        Sign out
      </Button>
      <Button data-signin onPress={() => client.setQueryData(SESSION_KEY, SIGNED_IN)}>
        Sign in
      </Button>
      <Button data-settings onPress={() => void navigate({ to: '/settings' })}>
        Settings
      </Button>
      <Button data-workspace onPress={() => void navigate({ to: '/' })}>
        Workspace
      </Button>
      <Button data-close-desktop onPress={() => setMounted(false)}>
        Close desktop
      </Button>
      {/* A sign-in page has no workspace, only the receiver every page mounts. */}
      {mounted && !signedOut && <Outlet />}
    </>
  );
};

/** The workspace, a conversation's page and Settings, under `root`. */
export const extensionDraftRoutes = (root: AnyRootRoute) => [
  createRoute({ getParentRoute: () => root, path: '/', component: WorkspaceFixture }),
  createRoute({ getParentRoute: () => root, path: '/chat/$key', component: WorkspaceFixture }),
  createRoute({
    getParentRoute: () => root,
    path: '/settings',
    component: BrowserExtensionSettings,
  }),
];

// The Chrome page, which its Chrome tests read and drive through `window.extensionDraft`.
const startPage = async (root: HTMLElement) => {
  const search = new URLSearchParams(location.search);
  const signedOut = search.has('signedOut');

  if (search.get('desktop') !== 'false') window.visorDesktop = extensionDraftDesktop();

  document.cookie = 'fixture-owner=fixture-session; SameSite=Strict; Path=/';

  const client = extensionDraftClient(signedOut);
  const fixture = extensionDraftRequests();
  const localFetch = window.fetch.bind(window);

  window.fetch = Object.assign(
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(input instanceof Request ? input.url : String(input), location.origin);

      fixture.requests.push(url.pathname);

      if (url.origin === location.origin && url.pathname.startsWith('/api/browser-extension/'))
        return localFetch(input, init);

      return fixture.answer(new Request(input instanceof Request ? input : url, init));
    },
    { preconnect: fetch.preconnect },
  );

  const rootRoute = createRootRoute({
    validateSearch: DashboardSearchSchema,
    component: () => <ExtensionDraftWindow signedOut={signedOut} />,
  });

  const router = createRouter({
    routeTree: rootRoute.addChildren(extensionDraftRoutes(rootRoute)),
    history: createMemoryHistory({ initialEntries: ['/'] }),
  });

  Object.assign(window, {
    extensionDraft: {
      requests: fixture.requests,
      sends: fixture.sends,
      sendMethods: fixture.sendMethods,
      completeSend: fixture.completeSend,
      picks: pendingPicks,
      pairingsChanged: () => pairingsChanged(client),
    },
  });

  await router.load();

  createRoot(root).render(
    <PreferencesProvider>
      <QueryClientProvider client={client}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </PreferencesProvider>,
  );
};

const root = document.getElementById('root');

if (root) await startPage(root);
