import {
  acceptCompletion,
  currentCompletions,
  setSelectedCompletion,
  startCompletion,
} from '@codemirror/autocomplete';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { getCM, Vim, vim } from '@replit/codemirror-vim';

import { lspExtension } from './file-editor-lsp';
import { fakeServer } from './lsp-server.fixture';
import { SessionClient } from './session-client';

const language = new URLSearchParams(location.search).get('language') ?? 'css';

const client = new SessionClient(
  {
    rootUri: 'file:///repo',
  },
  language === 'css' ? 'css' : 'standard',
);

type Message = {
  id?: string | number;
  method?: string;
  params?: {
    capabilities?: {
      textDocument?: { completion?: { completionItem?: { snippetSupport?: boolean } } };
    };
  };
};

const range = { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } };

const item = {
  label: language === 'css' ? 'color' : 'div',
  documentation: 'Already included documentation',
  insertTextFormat: 2,
  textEdit: {
    range,
    newText: language === 'css' ? 'color: ${1:red};$0' : '<${1:div}>$0</$1>',
  },
};

const items = [
  item,
  { label: 'literal', insertText: '$1', insertTextFormat: 1 },
  { label: 'defaults', textEditText: '${1:default}$0' },
  { label: 'escaped', insertText: '\\${name} \\$1 \\} \\\\ #{literal}$0', insertTextFormat: 2 },
];

const server = fakeServer<Message>(({ method, params }) => {
  if (method === 'initialize') {
    const { completionItem } = params?.capabilities?.textDocument?.completion ?? {};

    return {
      capabilities: {
        textDocumentSync: 1,
        completionProvider:
          language === 'typescript' || completionItem?.snippetSupport
            ? { resolveProvider: language === 'html' }
            : undefined,
      },
    };
  }

  if (method === 'completionItem/resolve') {
    return { ...item, documentation: 'Resolved documentation' };
  }

  return method === 'textDocument/completion' && language !== 'css'
    ? { items, itemDefaults: { insertTextFormat: 2, editRange: range } }
    : items;
});

client.connect(server.transport);

await client.initializing;

const view = new EditorView({
  extensions: [
    EditorState.allowMultipleSelections.of(true),
    vim(),
    lspExtension(client, `file:///repo/file.${language}`, language),
  ],
  parent: document.body,
});

const cm = getCM(view);

if (cm) Vim.handleKey(cm, 'i', 'user');

Object.assign(window, {
  completionFixture: {
    messages: server.sent,
    start: () => {
      view.focus();
      startCompletion(view);
    },
    options: () => currentCompletions(view.state).map(({ label }) => label),
    accept: (label: string) => {
      const index = currentCompletions(view.state).findIndex((item) => item.label === label);

      if (index < 0) return false;

      view.dispatch({ effects: setSelectedCompletion(index) });

      return acceptCompletion(view);
    },
    details: async () => {
      const option = currentCompletions(view.state).find(
        (item) => item.label === 'color' || item.label === 'div',
      );

      if (typeof option?.info !== 'function') return undefined;

      const info = await option.info(option);

      return info && 'dom' in info ? info.dom.textContent : undefined;
    },
    cursor: () => view.state.selection.main.head,
    snapshot: () => ({
      text: view.state.doc.toString(),
      selected: view.state.sliceDoc(view.state.selection.main.from, view.state.selection.main.to),
      insertMode: cm?.state.vim?.insertMode,
    }),
  },
});
