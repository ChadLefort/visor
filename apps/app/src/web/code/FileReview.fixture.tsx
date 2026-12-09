import { EditorView } from '@codemirror/view';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { EditorHostContext } from '@visor/editor/host';
import { editorSettings } from '@visor/editor/settings/store';
import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';

import { DASHBOARD_KEY } from '~/web/data/query-keys';
import { PreferencesProvider } from '~/web/preferences/PreferencesProvider';

import { editorHost } from './editor-host';

import '~/web/assets/styles/styles.css';
import '@visor/ui/assets/styles/tokens.css';
import '@visor/ui/assets/styles/components.css';
import '@visor/editor/testing/browser/assets/code.css';

import { CodeFile } from '@visor/editor/testing/browser/CodeFile.tsx';
import { openTab } from '@visor/editor/testing/tabs/code-tabs.ts';
import { EditorTabs } from '@visor/editor/testing/tabs/EditorTabs.tsx';
import { ContextMenuProvider } from '@visor/ui/context-menu/ContextMenu';

import { setVimMode } from '~/web/keys/vim-mode.fixture';
import { LeaderKeys } from '~/web/vim/LeaderKeys';

const asked = new URLSearchParams(location.search);
const DIRECTORY = '/repo';
const client = new QueryClient();

setVimMode(true);
editorSettings.setState({ inApp: !asked.has('read-only') });

const conversation = (summary: string, key: string) => ({
  key,
  summary,
  status: 'running',
  workspace: DIRECTORY,
  repository: DIRECTORY,
});

const openView = () => {
  const editor = document.querySelector<HTMLElement>('.cm-editor');

  return editor ? EditorView.findFromDOM(editor) : null;
};

Object.assign(window, {
  setRunning: (summaries: string[]) =>
    client.setQueryData(DASHBOARD_KEY, {
      tickets: summaries.map((summary, index) => conversation(summary, `DEMO-${index}`)),
      chats: [],
    }),
  documentText: () => openView()?.state.doc.toString(),
});

const App = () => {
  const [file, setFile] = useState<string | undefined>('src/app.ts');

  Object.assign(window, { showFile: setFile });

  useEffect(() => {
    if (file) {
      openTab(DIRECTORY, file);
    }
  }, [file]);

  return (
    <div className="code-file-pane" style={{ width: '100%' }} data-code-file-pane>
      <EditorTabs
        directory={DIRECTORY}
        file={file}
        onOpen={setFile}
        onClosed={setFile}
        onReveal={() => {}}
      />
      {file && <CodeFile directory={DIRECTORY} path={file} editor autoFocus />}
      <LeaderKeys />
    </div>
  );
};

const element = document.createElement('main');

document.body.append(element);
element.style.cssText = 'display:flex;height:100vh';
createRoot(element).render(
  <PreferencesProvider>
    <QueryClientProvider client={client}>
      <EditorHostContext value={editorHost}>
        <ContextMenuProvider>
          <App />
        </ContextMenuProvider>
      </EditorHostContext>
    </QueryClientProvider>
  </PreferencesProvider>,
);
