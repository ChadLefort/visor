import { forEachDiagnostic } from '@codemirror/lint';
import { EditorView } from '@codemirror/view';

import { lspExtension } from './file-editor-lsp';
import { fakeServer } from './lsp-server.fixture';
import { SessionClient } from './session-client';

const documents = new Map<string, string>();
const client = new SessionClient({ rootUri: 'file:///repo' });

type Message = {
  id?: number | string;
  method?: string;
  params?: {
    textDocument?: { uri: string; text?: string };
    contentChanges?: { text: string }[];
  };
};

const server = fakeServer<Message>(({ method, params }) => {
  const document = params?.textDocument;

  if (document && method === 'textDocument/didOpen') {
    documents.set(document.uri, document.text ?? '');
  }

  if (document && method === 'textDocument/didChange') {
    documents.set(document.uri, params.contentChanges?.[0]?.text ?? '');
  }

  if (method === 'initialize') {
    return { capabilities: { textDocumentSync: 1, diagnosticProvider: {} } };
  }

  const broken =
    document?.uri === 'file:///repo/b.ts' && documents.get('file:///repo/a.ts')?.includes('"text"');

  return {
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
});

client.connect(server.transport);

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
    messages: server.sent,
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
