import { forEachDiagnostic } from '@codemirror/lint';
import { EditorView } from '@codemirror/view';

import { lspExtension } from './file-editor-lsp';
import { SessionClient } from './session-client';

const handlers = new Set<(message: string) => void>();
const documents = new Map<string, string>();
const messages: { method?: string; params?: unknown }[] = [];
const client = new SessionClient({ rootUri: 'file:///repo' }, 'standard');

client.connect({
  subscribe: (handler) => {
    handlers.add(handler);
  },
  unsubscribe: (handler) => {
    handlers.delete(handler);
  },
  send: (text) => {
    const message = JSON.parse(text) as {
      id?: number | string;
      method?: string;
      params?: {
        textDocument?: { uri: string; text?: string };
        contentChanges?: { text: string }[];
      };
    };

    messages.push(message);

    const document = message.params?.textDocument;

    if (document && message.method === 'textDocument/didOpen') {
      documents.set(document.uri, document.text ?? '');
    }

    if (document && message.method === 'textDocument/didChange') {
      documents.set(document.uri, message.params?.contentChanges?.[0]?.text ?? '');
    }

    if (message.id === undefined) return;

    const broken =
      document?.uri === 'file:///repo/b.ts' &&
      documents.get('file:///repo/a.ts')?.includes('"text"');

    const result =
      message.method === 'initialize'
        ? { capabilities: { textDocumentSync: 1, diagnosticProvider: {} } }
        : {
            items: broken
              ? [
                  {
                    range: { start: { line: 0, character: 0 }, end: { line: 0, character: 1 } },
                    message: 'toFixed is not available on a string',
                    severity: 1,
                  },
                ]
              : [],
          };

    queueMicrotask(() => {
      for (const handler of handlers) {
        handler(JSON.stringify({ jsonrpc: '2.0', id: message.id, result }));
      }
    });
  },
});

await client.initializing;

const views = [
  new EditorView({
    doc: 'export const value = 1;',
    extensions: lspExtension(client, 'file:///repo/a.ts', 'typescript'),
    parent: document.body,
  }),
  new EditorView({
    doc: 'import { value } from "./a"; value.toFixed();',
    extensions: lspExtension(client, 'file:///repo/b.ts', 'typescript'),
    parent: document.body,
  }),
];

Object.assign(window, {
  lspFixture: {
    messages,
    diagnostics: () =>
      views.map((view) => {
        const messages: string[] = [];

        forEachDiagnostic(view.state, ({ message }) => {
          messages.push(message);
        });

        return messages;
      }),
    edit: (text: string) =>
      views[0]?.dispatch({ changes: { from: 0, to: views[0].state.doc.length, insert: text } }),
  },
});
