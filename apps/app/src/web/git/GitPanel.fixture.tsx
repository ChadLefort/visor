import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { commitScope } from '@visor/shared/diff-scopes';
import { type DiffScope } from '@visor/shared/types';
import { ContextMenuProvider } from '@visor/ui/context-menu/ContextMenu';
import { Toasts } from '@visor/ui/Toasts';
import { useState } from 'react';
import { createRoot } from 'react-dom/client';

import { setVimMode } from '@/web/keys/vim-preference';
import { PreferencesProvider } from '@/web/preferences/PreferencesProvider';
import { useVimNavigation } from '@/web/vim/useVimNavigation';

import '@/web/assets/styles/styles.css';
import '@visor/ui/assets/styles/typography.css';
import '@visor/ui/assets/styles/tokens.css';
import '@visor/ui/assets/styles/components.css';

import { ScopeChanges } from './ChangesTab';
import { ChatGitPanel } from './ChatGitPanel';
import { CodeGitFiles } from './CodeGitFiles';
import { CompareWithWorkingTree } from './compare-context';
import { gitViewPath } from './git-views';
import { GitPanel } from './GitPanel';
import { GitView } from './GitView';

const search = new URLSearchParams(location.search);
const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });

// `?vim` turns on Vim navigation, mounted as the app's root mounts it.
if (search.has('vim')) setVimMode(true);

/** What the panel opened last, for a test to read. */
const opened: string[] = [];

Object.assign(window, { opened });

const CodePanel = () => {
  const [tab, setTab] = useState<'changes' | 'history'>(
    search.get('tab') === 'history' ? 'history' : 'changes',
  );

  const [view, setView] = useState(search.get('view') ?? undefined);

  const open = (path: string) => {
    opened.push(path);
    setView(path);
  };

  return (
    <>
      <section className="git-window-center" aria-label="Code">
        {view ? (
          <GitView target={{ folder: '/repo' }} path={view} onOpen={open} />
        ) : (
          <p>No tab open</p>
        )}
      </section>
      <GitPanel
        target={{ folder: '/repo' }}
        tab={tab}
        onTab={setTab}
        onOpenFile={(path, side) => open(gitViewPath({ kind: 'change', side, path }))}
        onOpenCommit={(row) => open(gitViewPath({ kind: 'commit', id: row.id }))}
        onOpenGraph={() => open(gitViewPath({ kind: 'graph' }))}
        onAsked={(key) => opened.push(`chat:${key}`)}
      />
    </>
  );
};

const ChatPanel = () => {
  const [tab, setTab] = useState<'changes' | 'history'>('changes');
  const [scope, setScope] = useState<DiffScope>('working');

  return (
    <CompareWithWorkingTree
      value={(id) => {
        setScope(commitScope(id));
        setTab('changes');
      }}
    >
      <ChatGitPanel
        ticketKey="TEST-431"
        scope={scope}
        onScope={setScope}
        tab={tab}
        onTab={setTab}
        onOpen={(view) => opened.push(JSON.stringify(view))}
      />
    </CompareWithWorkingTree>
  );
};

// A comparison's files, only to read, as a chat shows them against main.
const ScopePanel = () => (
  <aside className="git-panel" aria-label="Git">
    <ScopeChanges
      compared="Against main"
      files={[
        { path: 'src/greeting.ts', change: 'modified', added: 1, removed: 1 },
        { path: 'src/styles/banner.css', change: 'added', added: 3 },
        { path: 'index.html', change: 'modified', added: 1 },
      ]}
      onOpen={(path) => opened.push(path)}
    />
  </aside>
);

// A view's files in Code's sidebar, `?view` naming the view.
const FilesPanel = () => (
  <aside aria-label="Files" style={{ display: 'flex', flexDirection: 'column', width: 260 }}>
    <CodeGitFiles
      folder="/repo"
      path={search.get('view') ?? ''}
      onOpen={(path) => opened.push(path)}
      onBack={() => opened.push('back')}
    />
  </aside>
);

const PANELS = { chat: ChatPanel, scope: ScopePanel, files: FilesPanel };

const Fixture = () => {
  const Panel = PANELS[search.get('panel') as keyof typeof PANELS] ?? CodePanel;

  useVimNavigation();

  return (
    <main id="main-content" style={{ display: 'flex', height: '100dvh' }}>
      {/* `?scope` puts it in a Vim scope view, as Code's own section is. */}
      <section
        aria-label="Code view"
        data-vim-scope={search.has('scope') || undefined}
        style={{ display: 'flex', flex: 1 }}
      >
        <Panel />
      </section>
    </main>
  );
};

createRoot(document.getElementById('root')!).render(
  <PreferencesProvider>
    <QueryClientProvider client={client}>
      <ContextMenuProvider>
        <Fixture />
        <Toasts />
      </ContextMenuProvider>
    </QueryClientProvider>
  </PreferencesProvider>,
);
