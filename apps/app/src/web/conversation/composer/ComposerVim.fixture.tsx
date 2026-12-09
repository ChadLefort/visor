import { EditorView } from '@codemirror/view';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import type { AgentStatus } from '@visor/shared/chats/conversation';
import type { Ticket } from '@visor/shared/chats/ticket';
import { available } from '@visor/ui/commands/registry';
import { setKeybindings } from '@visor/ui/keys/keymap';
import { storedState } from '@visor/ui/state/persisted.fixture';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { createRoot } from 'react-dom/client';
import * as z from 'zod/mini';

import { DASHBOARD_KEY, SESSION_KEY } from '~/web/data/query-keys';
import { setVimMode } from '~/web/keys/vim-mode.fixture';
import { PreferencesProvider } from '~/web/preferences/PreferencesProvider';
import { DashboardSearchSchema } from '~/web/router/search';
import { useWithdrawMessage } from '~/web/runs/ticket-actions';
import { LeaderKeys } from '~/web/vim/LeaderKeys';

import { QuoteProvider } from '../QuoteContext';
import { Composer } from './Composer';
import { STASH_KEY } from './stash-key';
import { useComposerDraft } from './useComposerDraft';

const StoredStashesSchema = z.optional(z.object({ drafts: z.unknown() }));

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

const record = (name: string, value: string) => {
  const list = JSON.parse(document.body.dataset[name] ?? '[]') as string[];

  document.body.dataset[name] = JSON.stringify([...list, value]);
};

const fixtureImage = {
  mimeType: 'image/png' as const,
  data: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aPrsAAAAASUVORK5CYII=',
};

const fixtureFetch = async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = new URL(
    typeof input === 'string' ? input : input instanceof URL ? input.href : input.url,
    location.origin,
  );

  if (url.pathname === '/api/code/search') {
    const q = url.searchParams.get('q') ?? '';

    return Response.json({
      mode: 'files',
      files: [{ path: `a/${q || 'first'}.ts` }],
      total: 1,
    });
  }

  if (url.pathname.endsWith('/withdraw')) {
    if (document.body.dataset.withdrawFails) {
      return Response.json({ error: 'Visor has already read that message.' }, { status: 409 });
    }

    return Response.json({ content: 'Restored message.', images: [fixtureImage] });
  }

  if (url.pathname.endsWith('/messages')) {
    const body = JSON.parse(typeof init?.body === 'string' ? init.body : '{}') as {
      content: string;
      images: unknown;
      fileMentions?: unknown;
    };

    record('sent', body.content);
    record('sentImages', JSON.stringify(body.images));
    record('sentMentions', JSON.stringify(body.fileMentions ?? []));

    return Response.json({ ok: true });
  }

  return Response.json({ error: 'Unexpected fixture request.' }, { status: 404 });
};

window.fetch = Object.assign(fixtureFetch, { preconnect: fetch.preconnect });

setVimMode(true);

// Yanks go to the clipboard, which a headless page can't write.
Object.defineProperty(navigator, 'clipboard', {
  value: { writeText: async (text: string) => record('copied', text) },
});

type Position = { line: number; ch: number };

type VimAdapter = {
  state: { vim?: { insertMode: boolean; visualMode: boolean; sel: { head: Position } } };
  indexFromPos: (position: Position) => number;
};

const editor = () => {
  const element = document.querySelector<HTMLElement>('.composer .cm-editor');
  const view = element && EditorView.findFromDOM(element);
  const cm = (view as { cm?: VimAdapter } | null)?.cm;

  if (!view || !cm?.state.vim) throw new Error('No composer with Vim yet');

  return { view, cm };
};

const escape = (view: EditorView) =>
  view.contentDOM.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));

Object.assign(window, {
  composerVim: {
    setKeybindings,
    commands: () => available().map((command) => command.label),
    stored: async () =>
      JSON.stringify(z.parse(StoredStashesSchema, await storedState(STASH_KEY))?.drafts),
    ready: () => {
      try {
        return Boolean(editor());
      } catch {
        return false;
      }
    },
    set: (text: string, cursor: number) => {
      const { view, cm } = editor();
      const typingOrSelecting = () => cm.state.vim?.insertMode || cm.state.vim?.visualMode;

      if (typingOrSelecting()) escape(view);

      if (typingOrSelecting()) escape(view);

      view.dispatch({
        changes: { from: 0, to: view.state.doc.length, insert: text },
        selection: { anchor: cursor },
      });
      document.body.dataset.copied = '[]';
    },
    state: () => {
      const { view, cm } = editor();
      const vim = cm.state.vim;

      return {
        text: view.state.doc.toString(),
        cursor: vim?.visualMode ? cm.indexFromPos(vim.sel.head) : view.state.selection.main.head,
        mode: document.querySelector('.composer')?.getAttribute(VIM.editor),
        copied: JSON.parse(document.body.dataset.copied ?? '[]').at(-1) ?? '',
      };
    },
  },
});

const FixtureComposer = () => {
  const draft = useComposerDraft(ticket);
  const withdraw = useWithdrawMessage(ticket.key, draft.restore);

  return (
    <>
      <button type="button" data-cancel-message onClick={() => withdraw.mutate('123')}>
        Cancel pending
      </button>
      <button type="button" data-attach-image onClick={() => draft.changeImages([fixtureImage])}>
        Attach image
      </button>
      {withdraw.error && <p role="alert">{withdraw.error.message}</p>}
      <Composer
        ticket={ticket}
        agent={agent}
        draft={draft}
        onScroll={(action) => record('scrolled', action)}
      />
    </>
  );
};

const Fixture = () => (
  <QueryClientProvider client={client}>
    <div className="conversation-panel" data-conversation-panel>
      <div {...{ [VIM.scroll]: true }} tabIndex={-1} />
      <QuoteProvider>
        <FixtureComposer />
      </QuoteProvider>
    </div>
    <LeaderKeys />
  </QueryClientProvider>
);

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
