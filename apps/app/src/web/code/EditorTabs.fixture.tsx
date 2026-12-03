import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';

import { PreferencesProvider } from '~/web/preferences/PreferencesProvider';

import '~/web/assets/styles/styles.css';
import '@visor/ui/assets/styles/tokens.css';
import '@visor/ui/assets/styles/components.css';
import '@visor/editor/testing/browser/assets/code.css';

import { setAutosaveMode } from '@visor/editor/file-editor/autosave-mode';
import { EditorHostContext } from '@visor/editor/host';
import { editorSettings } from '@visor/editor/settings/store';
import { CodeFile } from '@visor/editor/testing/browser/CodeFile.tsx';
import { openTab } from '@visor/editor/testing/tabs/code-tabs.ts';
import { EditorTabs } from '@visor/editor/testing/tabs/EditorTabs.tsx';
import { noteRecentFile } from '@visor/editor/testing/tabs/file-history.ts';
import { RecentFiles } from '@visor/editor/testing/tabs/RecentFiles.tsx';
import { runShortcut } from '@visor/ui/commands/registry';
import { ContextMenuProvider } from '@visor/ui/context-menu/ContextMenu';

import { recordingPhone } from '~/web/commands/phone-host.fixture';
import { setVimMode } from '~/web/keys/vim-preference';
import { LeaderKeys } from '~/web/vim/LeaderKeys';

import { editorHost } from './editor-host';
import { phoneEditor } from './phone-editor';

setVimMode(true);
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
      <LeaderKeys />
    </div>
  );
};

// `?phone` hosts the editor as the iPhone app does, with what the page tells the app kept here.
const { told: toPhone, win, host: phoneHost } = recordingPhone();
const phone = new URLSearchParams(location.search).has('phone');
const hosted = phoneEditor(client, () => {}, phoneHost);

if (phone) {
  hosted.serve();
}

Object.assign(window, { toPhone, phoneTabMethods: win.visorPhone });

const host = phone ? { ...editorHost, surface: hosted.surface } : editorHost;

const element = document.createElement('main');

document.body.append(element);
element.style.cssText = 'display:flex;height:100vh';
createRoot(element).render(
  <PreferencesProvider>
    <QueryClientProvider client={client}>
      <EditorHostContext value={host}>
        <ContextMenuProvider>
          <App />
        </ContextMenuProvider>
      </EditorHostContext>
    </QueryClientProvider>
  </PreferencesProvider>,
);
