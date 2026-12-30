import { useEffect, useState } from 'react';

import { EditorPage } from '../file-editor/editor-host.fixture';
import type { EditorPageProps } from '../file-editor/editor-host.fixture';

import '@visor/ui/assets/styles/tokens.css';
import '@visor/ui/assets/styles/components.css';
import '../browser/assets/code.css';

import { runShortcut } from '@visor/ui/commands/registry';

import { CodeFile } from '../browser/CodeFile';
import { editorSettings } from '../settings/store';
import { openTab } from './code-tabs';
import { EditorTabs } from './EditorTabs';
import { noteRecentFile } from './file-history';
import { RecentFiles } from './RecentFiles';

editorSettings.setState({ inApp: true });
Object.assign(window, { editorSettings });

const DIRECTORY = '/repo';
const FILES = ['src/a.ts', 'src/b.ts', 'src/crlf.ts', 'README.md', 'logo.png', 'logo.svg'];

window.addEventListener('keydown', (event) => {
  if (!event.defaultPrevented && runShortcut(event)) {
    event.preventDefault();
  }
});

const Tabs = ({ host, children }: Omit<EditorPageProps, 'client'>) => {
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
    host.navigation.connect({
      files: () => FILES,
      open: (path) => {
        if (FILES.includes(path)) {
          setFile(path);
        }

        return FILES.includes(path);
      },
    });
  }, [host]);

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
      {children}
    </div>
  );
};

export const EditorTabsPage = ({ client, host, children }: EditorPageProps) => (
  <EditorPage client={client} host={host}>
    <Tabs host={host}>{children}</Tabs>
  </EditorPage>
);
