import { EditorView } from '@codemirror/view';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { EditorHostContext } from '@visor/editor/host';
import { ListTree } from 'lucide-react';
import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';

import { PreferencesProvider } from '~/web/preferences/PreferencesProvider';

import { editorHost } from './editor-host';

import '~/web/assets/styles/styles.css';
import '@visor/ui/assets/styles/tokens.css';
import '@visor/ui/assets/styles/components.css';
import '@visor/editor/testing/browser/assets/code.css';

import { setViewPreference, useViewPreference } from '@visor/editor/file-editor/view-preferences';
import { codeFileOptions } from '@visor/editor/queries';
import { useSplitKeys } from '@visor/editor/testing/browser/useSplitKeys.ts';
import { EditorDialogs } from '@visor/editor/testing/file-editor/EditorDialogs.tsx';
import FileEditor from '@visor/editor/testing/file-editor/FileEditor.tsx';
import { PathRevealContext } from '@visor/editor/testing/symbols/path-reveal.ts';
import { SymbolMap } from '@visor/editor/testing/symbols/SymbolMap.tsx';
import { SYMBOL_MAP } from '@visor/editor/testing/tab-commands.ts';
import { useCommands } from '@visor/ui/commands/registry';
import { ContextMenuProvider } from '@visor/ui/context-menu/ContextMenu';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { focusPane } from '@visor/ui/vim/regions';

import { setVimMode } from '~/web/keys/vim-preference';
import { AppKeys } from '~/web/vim/LeaderKeys';

setVimMode(true);

const search = new URLSearchParams(location.search);
const directory = search.get('folder') ?? '';
const revealed: string[] = [];
const reveal = (path: string) => void revealed.push(path);

const selectedText = () => {
  const editor = document.querySelector<HTMLElement>('.cm-editor');
  const view = editor && EditorView.findFromDOM(editor);
  const { from, to } = view?.state.selection.main ?? { from: 0, to: 0 };

  return view?.state.sliceDoc(from, to);
};

Object.assign(window, {
  revealed,
  selectedText,
});

const Editor = () => {
  const [path, setPath] = useState(search.get('path') ?? 'src/app.ts');
  const { data } = useQuery(codeFileOptions(directory, path));
  const mapOpen = useViewPreference('symbolMap');

  useEffect(() => {
    Object.assign(window, { openPath: setPath });
    editorHost.navigation.connect({
      files: () => [],
      open: (next) => {
        setPath(next);

        return true;
      },
    });
  }, []);

  useCommands([
    {
      id: SYMBOL_MAP,
      leader: 'leader.symbol-map' as const,
      label: 'Toggle',
      icon: ListTree,
      run: () => setViewPreference('symbolMap', !mapOpen),
    },
  ]);

  const onKeyDownCapture = useSplitKeys({
    split: undefined,
    moveTo: () => {},
    focusTree: () => {},
    focusCode: () => {},
    leave: focusPane,
  });

  return (
    <div
      className="code-main"
      style={{ flex: 1, minHeight: 0 }}
      {...{ [VIM.scope]: true }}
      onKeyDownCapture={onKeyDownCapture}
    >
      <div
        className="code-file-pane"
        style={{ flex: 1 }}
        data-code-file-pane
        {...{ [VIM.pane]: true }}
      >
        {data && 'text' in data && data.path === path ? (
          <FileEditor
            key={path}
            directory={directory}
            file={data}
            readOnly={search.has('read-only')}
            autoFocus
          />
        ) : null}
      </div>
      {mapOpen && <SymbolMap />}
    </div>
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
          <PathRevealContext value={reveal}>
            <Editor />
          </PathRevealContext>
          <EditorDialogs />
          <AppKeys />
        </ContextMenuProvider>
      </EditorHostContext>
    </QueryClientProvider>
  </PreferencesProvider>,
);
