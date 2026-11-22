import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
  useLocation,
  useNavigate,
  useParams,
  useRouterState,
} from '@tanstack/react-router';
import { DEFAULT_APPEARANCE } from '@visor/shared/appearance/themes';
import type { ConversationSnapshot } from '@visor/shared/conversation';
import { ContextMenuProvider } from '@visor/ui/context-menu/ContextMenu';
import { Button } from '@visor/ui/controls';
import { createRoot } from 'react-dom/client';

import { DASHBOARD_KEY, SESSION_KEY, snapshotKey } from '@/web/data/query-keys';
import { dashboard } from '@/web/local-tasks/test-fixtures';
import { PreferencesProvider } from '@/web/preferences/PreferencesProvider';
import { DashboardSearchSchema } from '@/web/router/search';
import { holdWorkspaceMain } from '@/web/shell/workspace-elements';
import { openSideChat } from '@/web/side-chats/side-chat';
import { SideChat } from '@/web/side-chats/SideChat';

import '@/web/assets/styles/styles.css';
import '@visor/ui/assets/styles/typography.css';
import '@visor/ui/assets/styles/tokens.css';
import '@visor/ui/assets/styles/components.css';
import { activitySnapshot } from './activity-data.fixture';
import { Conversation } from './Conversation';

const client = new QueryClient({ defaultOptions: { queries: { enabled: false, retry: false } } });

const messages = (chat: string, length: number) =>
  Array.from({ length }, (_, index) => ({
    id: `${chat}-${index}`,
    role: index % 2 ? ('assistant' as const) : ('user' as const),
    text: `${chat} message ${index}\n\n${'A paragraph of fixture conversation. '.repeat(10)}\n\n\`\`\`ts\nconst value = ${index};\n\`\`\``,
  }));

// An idle chat with long messages, each with a code block that highlights after it renders.
const chat = (key: string, length: number) => {
  const snapshot = activitySnapshot('waiting', '2026-01-01T00:00:00Z');

  return {
    ...snapshot,
    ticket: { ...snapshot.ticket, key, kind: 'chat' as const, summary: `Chat ${key}` },
    messages: messages(key, length),
  };
};

// Chats whose last turn is a short question, and a reply much shorter, or longer, than the
// transcript is tall.
const lastReply = (key: string, text: string) => {
  const snapshot = chat(key, 20);
  const turn = snapshot.messages.length - 2;

  return {
    ...snapshot,
    messages: snapshot.messages.map((message, index) => {
      if (index === turn) return { ...message, text: `${key} message ${turn}` };

      return index > turn ? { ...message, text } : message;
    }),
  };
};

const short = lastReply('short', 'short message 19');
const long = lastReply('long', `long message 19\n\n${'A long reply paragraph. '.repeat(400)}`);

// A chat opened from the list starts with what the list knew, then the rest of its messages arrive.
const late = { before: chat('late', 40), after: chat('late', 170) };

// A long chat's latest page, with older messages still to read in.
const paged = { ...chat('paged', 40), earlier: true as const };

const STUDIO = 'https://studio.example.test';

// A question handed to Studio, a linked instance with a server badge, whose answer came back as a
// report the agent had nothing to add to, then a subagent's report, which keeps its own icon.
const reports = {
  ...chat('reports', 0),
  messages: [
    { id: 'reports-ask', role: 'user' as const, text: '@studio which carry-on bag?' },
    {
      id: 'reports-passed',
      role: 'assistant' as const,
      text: "I've passed your carry-on bag question to Studio.",
    },
    {
      id: 'reports-studio',
      role: 'user' as const,
      source: 'agent' as const,
      agent: 'Studio',
      instance: STUDIO,
      text: `Studio picks the Away Carry-On.\n\n[Open it on Studio](${STUDIO}/chat/chat-bags)`,
    },
    {
      id: 'reports-quiet',
      role: 'tool' as const,
      text: '',
      toolName: 'nothing_to_add',
      toolCallId: 'call-quiet',
      toolPhase: 'call' as const,
      toolArguments: '{}',
    },
    {
      id: 'reports-quiet-result',
      role: 'tool' as const,
      text: JSON.stringify([{ type: 'text', text: 'Nothing shown. Stop here.' }]),
      toolName: 'nothing_to_add',
      toolCallId: 'call-quiet',
      toolPhase: 'result' as const,
    },
    {
      id: 'reports-reviewer',
      role: 'user' as const,
      source: 'agent' as const,
      agent: 'Reviewer',
      text: 'The checkout changes look right.',
    },
  ],
};

for (const snapshot of [chat('a', 40), chat('b', 170), short, long, late.before, paged, reports])
  client.setQueryData(snapshotKey(snapshot.ticket.key), snapshot);

client.setQueryData(['link'], {
  linked: true,
  self: 'https://tower.example.test',
  master: 'https://tower.example.test',
  members: [
    { url: 'https://tower.example.test', name: 'Tower' },
    { url: STUDIO, name: 'Studio', color: '#c586c0', icon: 'server' },
  ],
  sync: { todos: false, calendar: false },
});

client.setQueryData(DASHBOARD_KEY, dashboard);
client.setQueryData(SESSION_KEY, { authenticated: true, owner: { id: 'owner' } });

// Snapshots stream nowhere here.
class QuietSource extends EventTarget {
  readyState = 1;
  close() {}
}

// The side chat drawer is modal, so the page behind it is driven through these. `holdNavigation`
// keeps the next navigation loading until `releaseNavigation`, as a route's data can.
let held: Promise<void> | undefined;
let release = () => {};

declare global {
  interface Window {
    /** Chat A's reply so far, as the stream leaves it between two bursts. */
    replyStreams: (partial: string) => void;
    /** Chat A's reply as it's stored once the turn ends, in place of what streamed. */
    replyLands: (text: string) => void;
  }
}

Object.assign(window, {
  EventSource: QuietSource,
  openSideChat,
  messagesArrive: () => void client.setQueryData(snapshotKey('late'), late.after),
  // The owner's choice in Appearance, as the dashboard carries it to every device.
  messagesTakeSides: () =>
    void client.setQueryData(DASHBOARD_KEY, {
      ...dashboard,
      appearance: { ...DEFAULT_APPEARANCE, messageSides: true },
    }),
  // Chat A's model thinking before any answer shows, on a provider's model.
  modelThinks: (provider: string) =>
    void client.setQueryData<ConversationSnapshot>(
      snapshotKey('a'),
      (current) =>
        current && {
          ...current,
          ticket: { ...current.ticket, status: 'running' },
          responseActivity: { id: 'thinking' },
          agent: { ...current.agent, model: { ...current.agent.model, provider } },
        },
    ),
  // Chat A's reply so far, as the stream leaves it between two bursts.
  replyStreams: (partial: string) =>
    void client.setQueryData<ConversationSnapshot>(
      snapshotKey('a'),
      (current) =>
        current && { ...current, ticket: { ...current.ticket, status: 'running' }, partial },
    ),
  // Chat A's reply as it's stored once the turn ends, in place of what streamed.
  replyLands: (text: string) =>
    void client.setQueryData<ConversationSnapshot>(
      snapshotKey('a'),
      (current) =>
        current && {
          ...current,
          ticket: { ...current.ticket, status: 'waiting' },
          messages: [...current.messages, { id: 'a-reply', role: 'assistant', text }],
          partial: '',
        },
    ),
  changeSearch: () => void router.navigate({ to: '.', search: { zen: true } }),
  holdNavigation: () => {
    held = new Promise((resolve) => {
      release = resolve;
    });
  },
  releaseNavigation: () => {
    held = undefined;
    release();
  },
});

const OpenChat = () => {
  const { key = '' }: { key?: string } = useParams({ strict: false });
  const { data } = useQuery<ConversationSnapshot>({ queryKey: snapshotKey(key) });

  if (!data) return null;

  return (
    <section className="active-run">
      <div className="run-workspace" data-details="hidden">
        <Conversation key={key} snapshot={data} />
      </div>
    </section>
  );
};

const Fixture = () => {
  const navigate = useNavigate();
  const status = useRouterState({ select: (state) => state.status });
  const search = useLocation({ select: (location) => location.searchStr });
  const open = (key: string) => navigate({ to: '/chat/$key', params: { key } });

  return (
    <div className="app-shell" data-app-shell>
      <aside style={{ width: 180, flexShrink: 0 }}>
        <Button onPress={() => open('a')}>Chat A</Button>
        <Button onPress={() => open('b')}>Chat B</Button>
        <Button onPress={() => open('late')}>Late chat</Button>
        <Button onPress={() => open('short')}>Short reply chat</Button>
        <Button onPress={() => open('long')}>Long reply chat</Button>
        <Button onPress={() => open('paged')}>Paged chat</Button>
        <Button onPress={() => open('reports')}>Reports chat</Button>
        <output>
          {status} {search}
        </output>
      </aside>
      <div className="workspace-main" ref={holdWorkspaceMain}>
        <main id="main-content" className="main-content">
          <Outlet />
        </main>
      </div>
      <SideChat />
    </div>
  );
};

const root = createRootRoute({ validateSearch: DashboardSearchSchema, component: Fixture });

const chatRoute = createRoute({
  getParentRoute: () => root,
  path: '/chat/$key',
  beforeLoad: () => held,
  component: OpenChat,
});

// As the app's router: it puts back what scrolled on each page, by path.
const router = createRouter({
  routeTree: root.addChildren([chatRoute]),
  history: createMemoryHistory({ initialEntries: ['/chat/a'] }),
  scrollRestoration: true,
  scrollToTopSelectors: ['window', '#main-content'],
  getScrollRestorationKey: (location) => location.pathname,
});

await router.load();

const container = document.getElementById('root');

if (container)
  createRoot(container).render(
    <PreferencesProvider>
      <QueryClientProvider client={client}>
        <ContextMenuProvider>
          <RouterProvider router={router} />
        </ContextMenuProvider>
      </QueryClientProvider>
    </PreferencesProvider>,
  );
