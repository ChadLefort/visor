import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { createRoot } from 'react-dom/client';

import { PreferencesProvider } from '~/web/preferences/PreferencesProvider';

import '~/web/assets/styles/styles.css';
import '@visor/ui/assets/styles/tokens.css';
import '@visor/ui/assets/styles/components.css';
import '@visor/editor/testing/browser/assets/code.css';

import { EditorHostContext } from '@visor/editor/host';
import { codeFileOptions } from '@visor/editor/queries';
import { EditorPaneProvider } from '@visor/editor/testing/browser/editor-pane.ts';
import { EditorDialogs } from '@visor/editor/testing/file-editor/EditorDialogs.tsx';
import FileEditor from '@visor/editor/testing/file-editor/FileEditor.tsx';
import { ContextMenuProvider } from '@visor/ui/context-menu/ContextMenu';

import { setVimMode } from '~/web/keys/vim-preference';
import { LeaderKeys } from '~/web/vim/LeaderKeys';

import { editorHost } from './editor-host';

setVimMode(true);

const search = new URLSearchParams(location.search);
const directory = search.get('folder') ?? '';
const opened: string[] = [];

Object.assign(window, { opened });
editorHost.navigation.connect({
  files: () => [],
  open: (path, line) => {
    opened.push(`${path}:${line}`);

    return true;
  },
});

const Editor = () => {
  const { data } = useQuery(codeFileOptions(directory, 'src/app.ts'));
  const readOnly = search.has('read-only');

  if (!data || !('text' in data)) {
    return null;
  }

  return search.has('twice') ? (
    <>
      <EditorPaneProvider value={{ active: false, split: true, terminal: false }}>
        <FileEditor directory={directory} file={data} readOnly={readOnly} />
      </EditorPaneProvider>
      <EditorPaneProvider value={{ active: true, split: true, terminal: false }}>
        <FileEditor directory={directory} file={data} readOnly={readOnly} />
      </EditorPaneProvider>
    </>
  ) : (
    <FileEditor directory={directory} file={data} readOnly={readOnly} />
  );
};

const element = document.createElement('main');

document.body.append(element);
element.style.cssText = 'display:flex;height:100vh';
createRoot(element).render(
  <PreferencesProvider>
    <QueryClientProvider client={new QueryClient()}>
      <EditorHostContext value={editorHost}>
        <ContextMenuProvider>
          <Editor />
          <EditorDialogs />
          <LeaderKeys />
        </ContextMenuProvider>
      </EditorHostContext>
    </QueryClientProvider>
  </PreferencesProvider>,
);
