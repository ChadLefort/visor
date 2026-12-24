import { noop, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import type { StageAgentProgress } from '@visor/shared/agents/stage-agents';
import type { AgentStatus } from '@visor/shared/chats/conversation';
import type { HandOff } from '@visor/shared/chats/hand-offs';
import type { Ticket } from '@visor/shared/chats/ticket';
import type { Message } from '@visor/shared/chats/transcript';
import { fileContext } from '@visor/shared/code/file-context';
import { withInstanceColor } from '@visor/shared/link/instances';
import type { LinkView, RemoteChat } from '@visor/shared/link/link';
import { createRoot } from 'react-dom/client';

import { DASHBOARD_KEY, modelCatalogKey, SESSION_KEY } from '~/web/data/query-keys';
import { PreferencesProvider } from '~/web/preferences/PreferencesProvider';

import '~/web/assets/styles/styles.css';
import '@visor/ui/assets/styles/typography.css';
import '@visor/ui/assets/styles/tokens.css';
import '@visor/ui/assets/styles/components.css';

import { councilsOptions } from '~/web/council/council-api';
import { DashboardSearchSchema } from '~/web/router/search';
import { SETTINGS_KEY } from '~/web/settings/data';
import { linkOptions } from '~/web/settings/instances/link-hooks';
import { ToolDirectory } from '~/web/shared/markdown/tool-directory';

import { Composer } from '../composer/Composer';
import { useComposerDraft } from '../composer/useComposerDraft';
import { MessageItem } from '../messages/MessageItem';
import { agentDefinitionsOptions } from './agent-definitions';
import { ConversationMentions } from './conversation-mentions';

const MAC = 'https://pi-mac.example.test';
const TOWER = 'https://visor-tower.example.test';

const client = new QueryClient({ defaultOptions: { queries: { enabled: false, retry: false } } });

const opus = {
  provider: 'anthropic',
  id: 'claude-opus-5-5',
  name: 'Claude Opus 5.5',
  contextWindow: 200_000,
  thinkingLevels: ['off', 'low', 'medium', 'high'] as AgentStatus['model']['thinkingLevels'],
};

const flash = {
  provider: 'openrouter',
  id: 'deepseek/deepseek-v4.1-flash[1m]',
  name: 'DeepSeek-V4.1-Flash[1m]',
  contextWindow: 1_000_000,
  thinkingLevels: [] as AgentStatus['model']['thinkingLevels'],
};

client.setQueryData(SESSION_KEY, { authenticated: true, owner: { id: 'owner' } });
client.setQueryData(DASHBOARD_KEY, {
  tickets: [],
  jira: { enabled: false, baseline: false },
  capabilities: { chrome: false },
  speech: { hearing: false, speaking: false, listen: false, voice: 'glados' },
});

// oxlint-disable-next-line visor/comments -- server assigns missing member colors
// The server sends each member's color, picking one for a member that has none.
const link = {
  linked: true,
  self: MAC,
  master: MAC,
  members: [
    withInstanceColor({ url: MAC, name: 'Mac' }),
    { url: TOWER, name: 'Tower', color: '#4ec9b0', icon: 'server' },
  ],
  sync: { todos: false, calendar: false },
} satisfies LinkView;

client.setQueryData(linkOptions.queryKey, link);
client.setQueryData(modelCatalogKey('available'), {
  models: [opus, flash],
  workspace: { path: null, branch: null },
});

const ticket: Ticket = {
  key: 'chat-1',
  source: 'local',
  kind: 'chat',
  summary: 'Fixture',
  description: '',
  conversationId: '1',
  mode: 'manual',
  status: 'waiting',
  stage: 'research',
  stages: [],
  createdAt: '',
  updatedAt: '',
  results: [],
  repository: '/project-a',
};

client.setQueryData(SETTINGS_KEY, {
  revision: '1',
  settings: { workflows: [{ id: 'research-only', name: 'Research only', stages: [] }] },
});
client.setQueryData(councilsOptions(ticket.key).queryKey, [
  { name: 'co-review', source: 'visor', scope: 'global', path: '/councils/co-review.md' },
]);

const agent: AgentStatus = {
  model: { ...opus, provider: 'fixture', id: 'fixture', name: 'Fixture' },
  thinkingLevel: 'off',
  fast: false,
  context: { tokens: 0, window: 10_000, estimated: false },
  quota: { reason: 'Fixture' },
};

const originalFetch = window.fetch;

const fixtureFetch = async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = new URL(
    typeof input === 'string' ? input : input instanceof URL ? input.href : input.url,
    location.origin,
  );

  if (url.pathname.endsWith('/agent-definitions')) return originalFetch(input, init);

  if (url.pathname === '/api/code/search') {
    const q = url.searchParams.get('q') ?? '';
    const paths = ['src/app.ts', 'src/routes/(shop)/[id]/page.tsx', 'README.md'];

    return Response.json({
      mode: 'files',
      files: paths.filter((path) => path.includes(q)).map((path) => ({ path })),
      total: paths.length,
    });
  }

  if (url.pathname.endsWith('/remote-chats')) return Response.json(remoteChats);

  if (url.pathname.endsWith('/agents/7/messages')) {
    document.body.dataset.steered = typeof init?.body === 'string' ? init.body : '';

    return Response.json({ ok: true });
  }

  if (url.pathname.endsWith('/messages')) {
    document.body.dataset.sent = typeof init?.body === 'string' ? init.body : '';

    return Response.json({ ok: true });
  }

  if (url.pathname.endsWith('/hand-offs/retry')) {
    document.body.dataset.retried = typeof init?.body === 'string' ? init.body : '';

    return Response.json(handOffs[0]);
  }

  return Response.json({ error: 'Unexpected fixture request.' }, { status: 404 });
};

window.fetch = Object.assign(fixtureFetch, { preconnect: fetch.preconnect });

const handOffs: HandOff[] = [
  {
    id: 'request-1-0',
    instance: { url: TOWER, name: 'Tower' },
    model: { provider: 'anthropic', modelId: 'claude-opus-5-5', thinkingLevel: 'high' },
    status: 'started',
    chat: { key: 'chat-audit', summary: 'Run the migration audit' },
  },
  {
    id: 'request-1-1',
    instance: { url: MAC, name: 'Mac' },
    model: { provider: 'anthropic', modelId: 'claude-opus-5-5', thinkingLevel: 'high' },
    status: 'failed',
    error: "anthropic/claude-opus-5-5 isn't signed in on this instance.",
  },
  {
    id: 'request-1-2',
    instance: { url: TOWER, name: 'Tower' },
    status: 'started',
    continued: true,
    chat: {
      key: 'chat-staging',
      summary:
        'Audit the staging migrations and tell me whether anything is pending before the release goes out on Friday',
    },
  },
];

const remoteChats: RemoteChat[] = [
  {
    instance: { url: TOWER, name: 'Tower' },
    key: 'chat-audit',
    summary: 'Run the migration audit',
    number: 1,
    state: { status: 'completed', model: 'anthropic/claude-opus-5-5', updatedAt: '' },
  },
];

const agents: StageAgentProgress[] = [
  {
    id: '7',
    stage: 'implement',
    role: 'reviewer',
    assignment: 'Review the change.',
    agentName: 'Reviewer',
    color: 'purple',
    status: 'running',
    statusLabel: 'Working',
  },
  {
    id: '8',
    stage: 'implement',
    role: 'reviewer',
    assignment: 'Review the change.',
    agentName: 'Shop-Reviewer',
    color: 'purple',
    icon: '\uf00e',
    status: 'reported',
    statusLabel: 'Result ready',
  },
];

const sent: Message[] = [
  {
    id: 'switched',
    role: 'user',
    text: '@anthropic/claude-opus-5-5:high review the plan',
    sendOutcome: {
      ids: [],
      switched: {
        provider: 'anthropic',
        modelId: 'claude-opus-5-5',
        thinkingLevel: 'high',
      },
    },
  },
  {
    id: 'sent',
    role: 'user',
    sendOutcome: { ids: handOffs.map(({ id }) => id) },
    text: [
      'Ask @tower to run the audit with @anthropic/claude-opus-5-5:high, starting from @src/app.ts, then try @openrouter/deepseek/deepseek-v4.1-flash[1m].',
      fileContext([{ path: 'src/app.ts', content: 'export const answer = 42;\n' }]),
    ].join('\n\n'),
  },
  {
    id: 'started',
    role: 'tool',
    toolName: 'hand_off',
    toolCallId: 'call-1',
    toolPhase: 'result',
    text: `Started the chat "Run the migration audit." (chat-remote) on Tower: ${TOWER}/chat/chat-remote. Its answer comes back here as a report when it finishes.`,
  },
  { id: 'delegated', role: 'user', text: 'Ask @reviewer to check it, or a @subagent.' },
  { id: 'staged', role: 'user', text: 'Run @workflow:research-only, then @council:co-review.' },
];

const FixtureComposer = () => {
  const draft = useComposerDraft(ticket);

  return <Composer ticket={ticket} agent={agent} draft={draft} />;
};

const Fixture = () => (
  <QueryClientProvider client={client}>
    <ConversationMentions value={{ ticketKey: ticket.key, handOffs, agents, vm: undefined }}>
      <main className="mentions-fixture" style={{ padding: 16, maxWidth: 760 }}>
        <ToolDirectory.Provider value="/project-a">
          <section aria-label="Transcript">
            {sent.map((message) => (
              <MessageItem key={message.id} message={message} />
            ))}
          </section>
        </ToolDirectory.Provider>
        <div style={{ position: 'relative', marginTop: 360 }}>
          <FixtureComposer />
        </div>
      </main>
    </ConversationMentions>
  </QueryClientProvider>
);

const root = document.getElementById('root');
const rootRoute = createRootRoute({ validateSearch: DashboardSearchSchema, component: Fixture });
const index = createRoute({ getParentRoute: () => rootRoute, path: '/' });

const router = createRouter({
  routeTree: rootRoute.addChildren([index]),
  history: createMemoryHistory({ initialEntries: ['/'] }),
});

await client.query(agentDefinitionsOptions(ticket.key)).catch(noop);
await router.load();

if (root) {
  createRoot(root).render(
    <PreferencesProvider>
      <RouterProvider router={router} />
    </PreferencesProvider>,
  );
}
