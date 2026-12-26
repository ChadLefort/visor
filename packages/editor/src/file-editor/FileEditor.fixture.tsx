import { createTestEditorHost, FixturePreferences } from './editor-host.fixture';

const editorHost = createTestEditorHost();

import { setDiagnostics } from '@codemirror/lint';
import { EditorState, StateEffect } from '@codemirror/state';
import type { Extension } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createRoot } from 'react-dom/client';

import '@visor/ui/assets/styles/styles.css';
import '@visor/ui/assets/styles/tokens.css';
import '@visor/ui/assets/styles/components.css';
import '../browser/assets/code.css';

import { runCommand, useCommands, useRegisteredCommands } from '@visor/ui/commands/registry';
import { ContextMenuProvider } from '@visor/ui/context-menu/ContextMenu';
import { setKeybindings } from '@visor/ui/keys/keymap';
import { ChevronLeft } from 'lucide-react';
import { useState } from 'react';

import { EditorHostContext } from '../host';
import { sanitizeDocs } from '../lsp/docs';
import { editorSettings } from '../settings/store';
import FileEditor from './FileEditor';
import { setLanguageSettings } from './language-settings';

const asked = new URLSearchParams(location.search);

const file = {
  path: asked.get('path') ?? 'src/app.ts',
  size: 60,
  text: asked.get('text') ?? 'const first = 1;\nconst second = 2;\nconst third = 3;\n',
  revision: 'r1',
  ...(asked.get('encoding') ? { encoding: asked.get('encoding') ?? '' } : {}),
  ...(asked.get('refused') ? { refused: asked.get('refused') ?? '' } : {}),
  ...(asked.has('large') ? { large: true as const } : {}),
};

const openedFiles: string[] = [];

editorHost.navigation.connect({
  files: () => [],
  open: (path) => {
    openedFiles.push(path);

    return true;
  },
});

const client = new QueryClient();

window.EventSource = class {
  addEventListener() {}
  removeEventListener() {}
  close() {}
} as unknown as typeof EventSource;

const openView = () => EditorView.findFromDOM(document.querySelector<HTMLElement>('.cm-editor')!);

const addToEditor = (extension: Extension) =>
  openView()?.dispatch({ effects: StateEffect.appendConfig.of(extension) });

Object.assign(window, {
  markError: (from: number, to: number, message: string) => {
    const view = openView();

    view?.dispatch(setDiagnostics(view.state, [{ from, to, message, severity: 'error' }]));
  },
  selectionCount: () => openView()?.state.selection.ranges.length,
  documentText: () => openView()?.state.doc.toString(),
  openedFiles,
  runCommand,
  makeReadOnly: () => addToEditor(EditorState.readOnly.of(true)),
  setKeybindings,
  setLanguageSettings,
  editorSettings,
  sanitizeDocs,
});

const CommandsReady = () => {
  const ready = useRegisteredCommands().length > 0;

  return ready ? <div hidden data-commands-ready /> : null;
};

const Editor = () => {
  const [shown, setShown] = useState(file);

  Object.assign(window, {
    changeOnDisk: (text: string) => setShown({ ...file, text, revision: `disk-${text}` }),
  });

  return (
    <FileEditor directory="/repo" file={shown} readOnly={location.search.includes('read-only')} />
  );
};

const backs: string[] = [];

Object.assign(window, { backs });

const SplitWindow = () => {
  useCommands([
    {
      id: 'panes.back',
      label: 'Back in pane',
      icon: ChevronLeft,
      keys: 'panes.back',
      run: () => backs.push('back'),
    },
  ]);

  return null;
};

const element = document.createElement('main');

document.body.append(element);
element.style.cssText = 'display:flex;height:100vh';
createRoot(element).render(
  <FixturePreferences enabled={(asked.get('vim') ?? 'on') === 'on'}>
    <QueryClientProvider client={client}>
      <EditorHostContext value={editorHost}>
        <ContextMenuProvider>
          <Editor />
          {asked.has('split') && <SplitWindow />}
          <CommandsReady />
        </ContextMenuProvider>
      </EditorHostContext>
    </QueryClientProvider>
  </FixturePreferences>,
);
