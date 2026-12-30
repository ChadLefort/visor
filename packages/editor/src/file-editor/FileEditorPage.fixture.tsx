import { setDiagnostics } from '@codemirror/lint';
import { EditorState, StateEffect } from '@codemirror/state';
import type { Extension } from '@codemirror/state';
import { EditorView } from '@codemirror/view';

import { EditorPage } from './editor-host.fixture';
import type { EditorPageProps } from './editor-host.fixture';

import '@visor/ui/assets/styles/tokens.css';
import '@visor/ui/assets/styles/components.css';
import '../browser/assets/code.css';

import { runCommand, useRegisteredCommands } from '@visor/ui/commands/registry';
import { setKeybindings } from '@visor/ui/keys/keymap';
import { useEffect, useState } from 'react';

import { sanitizeDocs } from '../lsp/docs';
import { editorSettings } from '../settings/store';
import { JUMP_BACK } from '../tab-commands';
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
  const ready = useRegisteredCommands().some(({ id }) => id === JUMP_BACK);

  return ready ? <div hidden data-commands-ready /> : null;
};

const Editor = () => {
  const [shown, setShown] = useState(file);

  Object.assign(window, {
    changeOnDisk: (text: string) => setShown({ ...file, text, revision: `disk-${text}` }),
    showFile: (path: string) => setShown({ ...file, path }),
  });

  return (
    <FileEditor
      key={shown.path}
      directory="/repo"
      file={shown}
      readOnly={location.search.includes('read-only')}
    />
  );
};

export const FileEditorPage = ({ client, host, children }: EditorPageProps) => {
  useEffect(
    () =>
      host.navigation.connect({
        files: () => [],
        open: (path) => {
          openedFiles.push(path);

          return true;
        },
      }),
    [host],
  );

  return (
    <EditorPage client={client} host={host}>
      <Editor />
      {children}
      <CommandsReady />
    </EditorPage>
  );
};
