import { createTestEditorHost, FixturePreferences } from './editor-host.fixture';

const editorHost = createTestEditorHost();

import { setDiagnostics } from '@codemirror/lint';
import { EditorState, type Extension, StateEffect } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createRoot } from 'react-dom/client';

import '@visor/ui/assets/styles/styles.css';
import '@visor/ui/assets/styles/tokens.css';
import '@visor/ui/assets/styles/components.css';
import '../browser/assets/code.css';

import { runCommand, useRegisteredCommands } from '@visor/ui/commands/registry';
import { ContextMenuProvider } from '@visor/ui/context-menu/ContextMenu';
import { setKeybindings } from '@visor/ui/keys/keymap';
import { useState } from 'react';

import { EditorHostContext } from '../host';
import { sanitizeDocs } from '../lsp/docs';
import { setAutosaveMode } from './autosave-mode';
import FileEditor from './FileEditor';
import { setLanguageSettings } from './language-settings';

// A test can ask for another file, or for Vim off, in the page's address.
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

// No language server here: one that never answers, so nothing clears what a test marks.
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
  setAutosaveMode,
  sanitizeDocs,
});

// Tests type once the editor's commands are registered.
const CommandsReady = () => {
  const ready = useRegisteredCommands().length > 0;

  return ready ? <div hidden data-commands-ready /> : null;
};

// The file as a query brings it, for what happens when it changes on disk.
const Editor = () => {
  const [shown, setShown] = useState(file);

  Object.assign(window, {
    changeOnDisk: (text: string) => setShown({ ...file, text, revision: `disk-${text}` }),
  });

  return (
    <FileEditor folder="/repo" file={shown} readOnly={location.search.includes('read-only')} />
  );
};

const element = document.body.appendChild(document.createElement('main'));

element.style.cssText = 'display:flex;height:100vh';
createRoot(element).render(
  <FixturePreferences enabled={(asked.get('vim') ?? 'on') === 'on'}>
    <QueryClientProvider client={client}>
      <EditorHostContext value={editorHost}>
        <ContextMenuProvider>
          <Editor />
          <CommandsReady />
        </ContextMenuProvider>
      </EditorHostContext>
    </QueryClientProvider>
  </FixturePreferences>,
);
