import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import type { ConversationSnapshot } from '@visor/shared/chats/conversation';
import type { Message } from '@visor/shared/chats/transcript';
import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';

import { DASHBOARD_KEY, modelCatalogKey, SESSION_KEY } from '~/web/data/query-keys';
import { setVimMode } from '~/web/keys/vim-mode.fixture';
import { PreferencesProvider } from '~/web/preferences/PreferencesProvider';

import '~/web/assets/styles/styles.css';
import '@visor/ui/assets/styles/typography.css';
import '@visor/ui/assets/styles/tokens.css';
import '@visor/ui/assets/styles/components.css';

import { dashboard } from '@visor/shared/home/dashboard.fixture';

import { DashboardSearchSchema } from '~/web/router/search';
import { SETTINGS_KEY } from '~/web/settings/data';
import { settingsFixture } from '~/web/settings/fixtures.test-utils';
import { holdWorkspaceMain } from '~/web/shell/workspace-elements';
import { useVimNavigation } from '~/web/vim/useVimNavigation';

import { activitySnapshot } from './activity-data.fixture';
import { Conversation } from './Conversation';

const base = activitySnapshot('waiting', '');

export const seedSuggestedReplies = (client: QueryClient) => {
  client.setQueryData(SESSION_KEY, { authenticated: true, owner: { id: 'owner' } });
  client.setQueryData(SETTINGS_KEY, settingsFixture);
  client.setQueryData(modelCatalogKey(base.ticket.key), {
    models: [base.agent.model],
    workspace: { path: null, branch: null },
  });
};

const offer = (id: string, replies: string[], question?: string, waiting = false): Message => ({
  id,
  role: 'tool',
  text: 'Shown under your answer.',
  toolCallId: id,
  toolName: 'ask',
  toolPhase: 'result',
  toolArguments: JSON.stringify({
    question,
    waiting,
    options: replies.map((label) => ({ label })),
  }),
});

type FixtureProps = {
  withoutQuestion?: boolean;
  dismissed?: string;
  kept?: boolean;
  long?: boolean;
  waiting?: boolean;
};

const earlier = (long = false): Message[] =>
  Array.from({ length: long ? 40 : 0 }, (_, index) => ({
    id: `earlier-${index}`,
    role: index % 2 ? 'assistant' : 'user',
    text: `Earlier message ${index + 1}`,
  }));

const initial = ({
  withoutQuestion,
  dismissed,
  long,
  waiting,
}: FixtureProps): ConversationSnapshot => ({
  ...base,
  ticket: {
    ...base.ticket,
    kind: 'chat',
    status: 'waiting',
    ...(dismissed ? { dismissedReplies: dismissed } : {}),
  },
  messages: [
    ...earlier(long),
    { id: 'ask', role: 'user', text: 'The login redirect is broken.' },
    { id: 'plan', role: 'assistant', text: 'I can patch the fallback or rewrite the redirect.' },
    offer('first-offer', ['Patch the fallback', 'Rewrite the redirect']),
    { id: 'pick', role: 'user', text: 'Patch the fallback' },
    { id: 'done', role: 'assistant', text: 'Patched. Want tests or a pull request next?' },
    offer(
      'latest-offer',
      ['Add a test first', 'Open the pull request', 'Stop here'],
      withoutQuestion ? undefined : 'Tests or a pull request next?',
      waiting,
    ),
  ],
});

export const keptOffer = {
  question: 'Which way?',
  replies: ['Keep it small', 'Refactor the module'],
  answer: 'I can keep the fix small or refactor the module.',
};

const keptTurn = (): ConversationSnapshot => ({
  ...base,
  ticket: { ...base.ticket, kind: 'chat', status: 'running' },
  messages: [
    { id: 'ask', role: 'user', text: 'Which way should the fix go?' },
    { id: 'thought', role: 'assistant', text: '', thinking: 'Small fix or refactor.' },
    {
      id: 'kept-offer',
      role: 'tool',
      text: '',
      toolCallId: 'kept-offer',
      toolName: 'ask',
      toolPhase: 'call',
      toolArguments: JSON.stringify({
        question: keptOffer.question,
        waiting: false,
        options: keptOffer.replies.map((label) => ({ label })),
      }),
    },
    {
      id: 'kept-result',
      role: 'tool',
      text: 'Kept: these replies show as buttons under your answer once your turn ends.',
      toolCallId: 'kept-offer',
      toolName: 'ask',
      toolPhase: 'result',
      error: false,
    },
  ],
});

export const suggestedRepliesBackend = (hold = false) => {
  const sent: string[] = [];
  const dismissed: string[] = [];
  const held: (() => void)[] = [];

  const handleRequest = async (request: Request) => {
    const { pathname } = new URL(request.url);

    if (request.method === 'POST' && pathname.endsWith('/replies/dismiss')) {
      const { offer } = (await request.json()) as { offer: string };

      dismissed.push(offer);

      return Response.json({ ...base.ticket, dismissedReplies: offer });
    }

    if (request.method !== 'POST' || !pathname.endsWith('/messages')) {
      return Response.json({ error: 'Unexpected fixture request.' }, { status: 404 });
    }

    const { content } = (await request.json()) as { content: string };

    sent.push(content);

    // `?hold` keeps each send going until `release` lets it through.
    if (hold) {
      await new Promise<void>((resolve) => {
        held.push(resolve);
      });
    }

    setTimeout(() => window.dispatchEvent(new CustomEvent('fixture-sent', { detail: content })));

    return Response.json({ ok: true });
  };

  return { sent, dismissed, handleRequest, release: () => held.shift()?.() };
};

export const SuggestedRepliesFixture = ({ kept = false, ...variant }: FixtureProps) => {
  const [snapshot, setSnapshot] = useState(() => (kept ? keptTurn() : initial(variant)));

  useVimNavigation();

  useEffect(() => {
    const deliver = (event: Event) => {
      const text = event instanceof CustomEvent ? String(event.detail) : '';

      setSnapshot((current) => ({
        ...current,
        ticket: { ...current.ticket, status: 'running' },
        messages: [
          ...current.messages,
          { id: `sent-${current.messages.length}`, role: 'user', text },
        ],
      }));
    };

    window.addEventListener('fixture-sent', deliver);

    return () => window.removeEventListener('fixture-sent', deliver);
  }, []);

  return (
    <div className="app-shell" data-app-shell>
      <div className="workspace-main" ref={holdWorkspaceMain}>
        <main id="main-content" className="main-content">
          {snapshot.ticket.status === 'running' && (
            <button
              type="button"
              onClick={() =>
                setSnapshot((current) => ({
                  ...current,
                  ticket: { ...current.ticket, status: 'waiting' },
                  messages: [
                    ...current.messages,
                    { id: 'kept-answer', role: 'assistant', text: keptOffer.answer },
                  ],
                }))
              }
            >
              Finish the turn
            </button>
          )}
          <section className="active-run">
            <div className="run-workspace" data-details="hidden">
              <Conversation snapshot={snapshot} />
            </div>
          </section>
        </main>
      </div>
    </div>
  );
};

const root = document.getElementById('root');

if (root) {
  const client = new QueryClient({ defaultOptions: { queries: { enabled: false, retry: false } } });
  const search = new URLSearchParams(location.search);
  const backend = suggestedRepliesBackend(search.has('hold'));

  client.setQueryData(DASHBOARD_KEY, dashboard);
  seedSuggestedReplies(client);
  window.fetch = Object.assign(
    (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;

      return backend.handleRequest(new Request(new URL(url, location.origin), init));
    },
    { preconnect: fetch.preconnect },
  );
  Object.assign(window, { suggestedReplies: { sent: backend.sent, release: backend.release } });
  setVimMode(search.has('vim'));

  const router = createRouter({
    routeTree: createRootRoute({
      validateSearch: DashboardSearchSchema,
      component: () => (
        <SuggestedRepliesFixture long={search.has('long')} waiting={search.has('waiting')} />
      ),
    }),
    history: createMemoryHistory({ initialEntries: ['/'] }),
  });

  createRoot(root).render(
    <PreferencesProvider>
      <QueryClientProvider client={client}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </PreferencesProvider>,
  );
}
