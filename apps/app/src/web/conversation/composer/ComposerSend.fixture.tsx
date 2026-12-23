import { EditorView } from '@codemirror/view';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import type { StageAgentProgress } from '@visor/shared/agents/stage-agents';
import type { AgentStatus, ModelCatalog } from '@visor/shared/chats/conversation';
import type { Ticket } from '@visor/shared/chats/ticket';
import { runShortcut } from '@visor/ui/commands/registry';
import { createRoot } from 'react-dom/client';

import { DASHBOARD_KEY, modelCatalogKey, SESSION_KEY } from '~/web/data/query-keys';
import { setVimMode } from '~/web/keys/vim-mode.fixture';
import { PreferencesProvider } from '~/web/preferences/PreferencesProvider';
import { choose } from '~/web/preferences/store';
import { DashboardSearchSchema } from '~/web/router/search';
import { RunStatusline } from '~/web/runs/statusline/RunStatusline';
import { nowPlaying } from '~/web/speech/playback';

import { ConversationMentions } from '../mentions/conversation-mentions';
import { QuoteProvider } from '../QuoteContext';
import { Composer } from './Composer';
import { useComposerDraft } from './useComposerDraft';

import '~/web/assets/styles/styles.css';
import '@visor/ui/assets/styles/typography.css';
import '@visor/ui/assets/styles/tokens.css';
import '@visor/ui/assets/styles/components.css';

const client = new QueryClient({ defaultOptions: { queries: { enabled: false, retry: false } } });

client.setQueryData(SESSION_KEY, { authenticated: true, owner: { id: 'owner' } });

const params = new URLSearchParams(location.search);

client.setQueryData(DASHBOARD_KEY, {
  tickets: [],
  jira: { enabled: false, baseline: false },
  capabilities: { chrome: false },
  speech: {
    hearing: false,
    speaking: params.has('voice'),
    dictation: params.get('dictation') ?? 'unavailable',
    listen: false,
    voice: 'glados',
  },
});

window.addEventListener('keydown', (event) => {
  if (!event.defaultPrevented && runShortcut(event)) event.preventDefault();
});

const ticket: Ticket = {
  key: 'chat-1',
  source: 'local',
  kind: 'chat',
  summary: 'Fixture',
  description: '',
  conversationId: '1',
  mode: 'manual',
  status: 'running',
  stage: 'research',
  stages: [],
  createdAt: '',
  updatedAt: '',
  results: [],
};

const agent: AgentStatus = {
  model: {
    provider: 'fixture',
    id: 'fixture',
    name: 'Fixture',
    contextWindow: 10_000,
    thinkingLevels: [],
  },
  thinkingLevel: 'off',
  fast: false,
  context: { tokens: 0, window: 10_000, estimated: false },
  quota: { reason: 'Fixture' },
};

setVimMode(params.get('vim') !== 'off');

if (params.has('voice')) choose('voices', ticket.key, true);

// `?model=unavailable` signs the conversation's provider out, so its model can't run.
const catalog: ModelCatalog = {
  models: [agent.model, { ...agent.model, provider: 'other', id: 'other', name: 'Other' }],
  runnable:
    params.get('model') === 'unavailable' ? ['other/other'] : ['fixture/fixture', 'other/other'],
  availability: 'available',
  workspace: { path: null, branch: null },
};

client.setQueryData(modelCatalogKey(ticket.key), catalog);

Object.assign(window, {
  visorTalking: (talking: boolean) => nowPlaying.setState({ talking }),
  composerText: () => {
    const element = document.querySelector<HTMLElement>('.composer .cm-editor');

    return element ? EditorView.findFromDOM(element)?.state.doc.toString() : undefined;
  },
});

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
];

const FixtureComposer = () => {
  const draft = useComposerDraft(ticket);

  return (
    <>
      <output aria-label="Send status">{draft.send.status}</output>
      {/* Sends as a suggested reply or a voice note does, past the box, while one may be going. */}
      <button
        type="button"
        onClick={() =>
          draft.send.mutate({ content: 'A reply', requestId: crypto.randomUUID(), images: [] })
        }
      >
        Send a reply
      </button>
      <ConversationMentions value={{ ticketKey: ticket.key, handOffs: [], agents, vm: undefined }}>
        <Composer ticket={ticket} agent={agent} draft={draft} onScroll={() => {}}>
          <RunStatusline ticket={ticket} agent={agent} />
        </Composer>
      </ConversationMentions>
    </>
  );
};

const Fixture = () => (
  <QueryClientProvider client={client}>
    <div className="conversation-panel" data-conversation-panel>
      <QuoteProvider>
        <FixtureComposer />
      </QuoteProvider>
    </div>
  </QueryClientProvider>
);

const rootRoute = createRootRoute({ validateSearch: DashboardSearchSchema, component: Fixture });
const index = createRoute({ getParentRoute: () => rootRoute, path: '/' });

const router = createRouter({
  routeTree: rootRoute.addChildren([index]),
  history: createMemoryHistory({ initialEntries: ['/'] }),
});

await router.load();

const root = document.getElementById('root');

if (root) {
  createRoot(root).render(
    <PreferencesProvider>
      <RouterProvider router={router} />
    </PreferencesProvider>,
  );
}
