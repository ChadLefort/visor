import { EditorView } from '@codemirror/view';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { CodeChanges } from '@visor/shared/code/code';
import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';

import { EditorHostContext } from '../host';
import { editorSettings } from '../settings/store';
import { createTestEditorHost, FixturePreferences } from './editor-host.fixture';

import '@visor/ui/assets/styles/styles.css';
import '@visor/ui/assets/styles/tokens.css';
import '@visor/ui/assets/styles/components.css';
import '../browser/assets/code.css';

import { ContextMenuProvider } from '@visor/ui/context-menu/ContextMenu';

import { CodeFile } from '../browser/CodeFile';
import { openTab } from '../tabs/code-tabs';
import { EditorTabs } from '../tabs/EditorTabs';

const asked = new URLSearchParams(location.search);
const FOLDER = '/repo';
const client = new QueryClient();

editorSettings.setState({ inApp: !asked.has('read-only') });

const openView = () => {
  const editor = document.querySelector<HTMLElement>('.cm-editor');

  return editor ? EditorView.findFromDOM(editor) : null;
};

Object.assign(window, {
  documentText: () => openView()?.state.doc.toString(),
});

// One fake disk stream keeps delivering while React switches which file is mounted.
const listeners = new Set<(changes: CodeChanges) => void>();
const stream = new EventSource('/api/code/changes?' + new URLSearchParams({ folder: FOLDER }));

// How many changes have arrived, for a test to know one has before it looks.
let changesHeard = 0;

Object.assign(window, { changesHeard: () => changesHeard });

stream.addEventListener('change', (event) => {
  const changes = JSON.parse(event.data) as CodeChanges;

  changesHeard += 1;

  for (const listener of listeners) listener(changes);
});

const editorHost = createTestEditorHost({
  watchFolderChanges: (_folder, listener) => {
    listeners.add(listener);

    return () => {
      listeners.delete(listener);
    };
  },
});

// The Code view's own wiring, with a real stream and real queries against the test's fake disk.
const App = () => {
  const [file, setFile] = useState<string | undefined>('src/app.ts');

  Object.assign(window, { showFile: setFile });

  useEffect(() => {
    if (file) openTab(FOLDER, file);
  }, [file]);

  return (
    <div className="code-file-pane" style={{ width: '100%' }} data-code-file-pane>
      <EditorTabs
        folder={FOLDER}
        file={file}
        onOpen={setFile}
        onClosed={setFile}
        onReveal={() => {}}
      />
      {file && <CodeFile folder={FOLDER} path={file} editor autoFocus />}
    </div>
  );
};

const element = document.body.appendChild(document.createElement('main'));

element.style.cssText = 'display:flex;height:100vh';
createRoot(element).render(
  <FixturePreferences>
    <QueryClientProvider client={client}>
      <EditorHostContext value={editorHost}>
        <ContextMenuProvider>
          <App />
        </ContextMenuProvider>
      </EditorHostContext>
    </QueryClientProvider>
  </FixturePreferences>,
);
