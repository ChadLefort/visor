import { setDiagnostics } from '@codemirror/lint';
import { EditorState, type Extension, StateEffect } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createRoot } from 'react-dom/client';

import { DASHBOARD_KEY } from '@/web/data/query-keys';
import { PreferencesProvider } from '@/web/preferences/PreferencesProvider';

import '@/web/assets/styles/styles.css';
import '@visor/ui/assets/styles/tokens.css';
import '@visor/ui/assets/styles/components.css';
import '@visor/editor/testing/browser/assets/code.css';

import { setAutosaveMode } from '@visor/editor/file-editor/autosave-mode';
import { setLanguageSettings } from '@visor/editor/file-editor/language-settings';
import { EditorHostContext } from '@visor/editor/host';
import FileEditor from '@visor/editor/testing/file-editor/FileEditor.tsx';
import { sanitizeDocs } from '@visor/editor/testing/lsp/docs.ts';
import { runCommand, useCommands, useRegisteredCommands } from '@visor/ui/commands/registry';
import { ContextMenuProvider } from '@visor/ui/context-menu/ContextMenu';
import { setKeybindings } from '@visor/ui/keys/keymap';
import { FileSearch } from 'lucide-react';
import { useState } from 'react';

import { recordingPhone } from '@/web/commands/phone-host.fixture';
import { setVimMode } from '@/web/keys/vim-preference';
import { LeaderKeys } from '@/web/vim/LeaderKeys';

import { sendToConversation } from './ask-agent';
import { editorHost } from './editor-host';
import { phoneEditor } from './phone-editor';
import { SnippetChips } from './SnippetChips';

// A test can ask for another file, or for Vim off, in the page's address.
const asked = new URLSearchParams(location.search);

setVimMode((asked.get('vim') ?? 'on') === 'on');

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

// The conversations the browser test asks questions of.
const conversation = (key: string, summary: string) => ({
  key,
  summary,
  status: 'waiting',
  workspace: '/repo',
  repository: '/repo',
});

const setConversations = (tickets: unknown[]) =>
  client.setQueryData(DASHBOARD_KEY, { tickets, chats: [] });

setConversations([conversation('DEMO-1', 'Fix the thing')]);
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
  vimOff: () => setVimMode(false),
  sanitizeDocs,
  noConversations: () => setConversations([]),
  withComments: (fields: Record<string, unknown>) =>
    setConversations([{ ...conversation('DEMO-1', 'Fix the thing'), ...fields }]),
  sendWaiting: () =>
    sendToConversation(client, '/repo', { key: 'DEMO-1', summary: 'Fix the thing' }, ''),
  twoConversations: () =>
    setConversations([
      conversation('DEMO-1', 'Fix the thing'),
      conversation('DEMO-2', 'And the other'),
    ]),
});

// As the app has, so `f f` is on offer alongside Vim's own f.
const FindFiles = () => {
  useCommands([
    {
      id: 'find-files',
      label: 'Find files',
      icon: FileSearch,
      keys: 'app.find-files',
      run: () => {},
    },
  ]);

  return null;
};

// The leader keys only take Space once the editor's commands are on offer, a moment after it
// shows, so tests wait for this before typing.
const CommandsReady = () => {
  const ready = useRegisteredCommands().some(({ id }) => id !== 'find-files');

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

// `?phone` hosts the editor as the iPhone app does, with what the page tells the app kept here.
const { told: toPhone, host: phoneHost } = recordingPhone();
const phone = asked.has('phone');

if (phone) document.documentElement.setAttribute('data-phone-host', '');

Object.assign(window, { toPhone });

const host = phone
  ? { ...editorHost, surface: phoneEditor(client, () => {}, phoneHost).surface }
  : editorHost;

const element = document.body.appendChild(document.createElement('main'));

element.style.cssText = 'display:flex;height:100vh';
createRoot(element).render(
  <PreferencesProvider>
    <QueryClientProvider client={client}>
      <EditorHostContext value={host}>
        <ContextMenuProvider>
          <Editor />
          <SnippetChips folder="/repo" />
          <LeaderKeys />
          <FindFiles />
          <CommandsReady />
        </ContextMenuProvider>
      </EditorHostContext>
    </QueryClientProvider>
  </PreferencesProvider>,
);
