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
import { SessionClient } from './session-client';

const language = new URLSearchParams(location.search).get('language') ?? 'css';
const handlers = new Set<(message: string) => void>();
const messages: { method?: string }[] = [];

const client = new SessionClient(
  {
    rootUri: 'file:///repo',
  },
  language === 'css' ? 'css' : 'standard',
);

client.connect({
  subscribe: (handler) => {
    handlers.add(handler);
  },
  unsubscribe: (handler) => {
    handlers.delete(handler);
  },
  send: (text) => {
    const message = JSON.parse(text) as {
      id?: string | number;
      method?: string;
      params?: {
        capabilities?: {
          textDocument?: { completion?: { completionItem?: { snippetSupport?: boolean } } };
        };
      };
    };

    messages.push(message);

    if (message.id === undefined) return;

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

    const result =
      message.method === 'initialize'
        ? {
            capabilities: {
              textDocumentSync: 1,
              completionProvider:
                language === 'typescript' ||
                message.params?.capabilities?.textDocument?.completion?.completionItem
                  ?.snippetSupport
                  ? { resolveProvider: language === 'html' }
                  : undefined,
            },
          }
        : message.method === 'completionItem/resolve'
          ? { ...item, documentation: 'Resolved documentation' }
          : [
              item,
              { label: 'literal', insertText: '$1', insertTextFormat: 1 },
              { label: 'defaults', textEditText: '${1:default}$0' },
              {
                label: 'escaped',
                insertText: '\\${name} \\$1 \\} \\\\ #{literal}$0',
                insertTextFormat: 2,
              },
            ];

    queueMicrotask(() => {
      for (const handler of handlers) {
        handler(
          JSON.stringify({
            jsonrpc: '2.0',
            id: message.id,
            result:
              message.method === 'textDocument/completion' && language !== 'css'
                ? { items: result, itemDefaults: { insertTextFormat: 2, editRange: range } }
                : result,
          }),
        );
      }
    });
  },
});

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
    messages,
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
