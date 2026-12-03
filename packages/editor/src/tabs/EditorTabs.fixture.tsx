import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';

import { createTestEditorHost, FixturePreferences } from '../file-editor/editor-host.fixture';

import '@visor/ui/assets/styles/styles.css';
import '@visor/ui/assets/styles/tokens.css';
import '@visor/ui/assets/styles/components.css';
import '../browser/assets/code.css';

import { runShortcut } from '@visor/ui/commands/registry';
import { ContextMenuProvider } from '@visor/ui/context-menu/ContextMenu';

import { CodeFile } from '../browser/CodeFile';
import { setAutosaveMode } from '../file-editor/autosave-mode';
import { EditorHostContext } from '../host';
import { editorSettings } from '../settings/store';
import { openTab } from './code-tabs';
import { EditorTabs } from './EditorTabs';
import { noteRecentFile } from './file-history';
import { RecentFiles } from './RecentFiles';

editorSettings.setState({ inApp: true });
Object.assign(window, { setAutosaveMode });

const DIRECTORY = '/repo';
const FILES = ['src/a.ts', 'src/b.ts', 'src/crlf.ts', 'README.md', 'logo.png', 'logo.svg'];
const client = new QueryClient();

window.addEventListener('keydown', (event) => {
  if (!event.defaultPrevented && runShortcut(event)) {
    event.preventDefault();
  }
});

const editorHost = createTestEditorHost();

const App = () => {
  const [file, setFile] = useState<string | undefined>('src/a.ts');

  Object.assign(window, { showFile: setFile });

  useEffect(() => {
    if (!file) {
      return;
    }

    openTab(DIRECTORY, file);
    noteRecentFile(DIRECTORY, file);
  }, [file]);

  useEffect(() => {
    editorHost.navigation.connect({
      files: () => FILES,
      open: (path) => {
        if (FILES.includes(path)) {
          setFile(path);
        }

        return FILES.includes(path);
      },
    });
  }, []);

  return (
    <div className="code-file-pane" style={{ width: '100%' }} data-code-file-pane>
      <EditorTabs
        directory={DIRECTORY}
        file={file}
        onOpen={setFile}
        onClosed={setFile}
        onReveal={(path) => Object.assign(window, { revealed: path })}
      />
      <RecentFiles
        directory={DIRECTORY}
        tree={{ files: FILES.map((path) => ({ path })), truncated: false }}
        onOpen={setFile}
      />
      {file && <CodeFile directory={DIRECTORY} path={file} editor autoFocus />}
    </div>
  );
};

const element = document.createElement('main');

document.body.append(element);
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
