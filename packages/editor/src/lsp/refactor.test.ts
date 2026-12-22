import { afterEach, expect, spyOn, test } from 'bun:test';

import { LSPClient } from '@codemirror/lsp-client';
import { ChangeSet, EditorState } from '@codemirror/state';
import type { TransactionSpec } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';

import { pushDiagnostics } from './diagnostics';
import { codeActions, fileMoveEdits, prepareRename } from './refactor';
import { SessionClient } from './session-client';
import { stopLspServer } from './sessions';

class Source {
  static servers = new Map<string, Source>();
  listeners = new Map<string, (event: { data: string }) => void>();

  constructor(url: string) {
    const language = new URL(url, 'http://fixture').searchParams.get('language') ?? '';

    Source.servers.set(language, this);
    queueMicrotask(() => this.emit('session', { id: language, provider: 'standard' }));
  }

  addEventListener(name: string, listener: (event: { data: string }) => void) {
    this.listeners.set(name, listener);
  }

  emit(name: string, value: unknown) {
    this.listeners.get(name)?.({ data: JSON.stringify(value) });
  }

  close() {}
}

const realSource = globalThis.EventSource;
const realFetch = globalThis.fetch;
const directory = '/move-fixture';

for (const mode of ['word', 'prepared', 'unsupported', 'failure'] as const) {
  test(`rename preparation handles ${mode} servers`, async () => {
    const client = new LSPClient();

    client.initializing = Promise.resolve(null);
    client.serverCapabilities = {
      renameProvider:
        mode === 'unsupported' ? false : mode === 'word' ? true : { prepareProvider: true },
    };

    const request = spyOn(client, 'request').mockResolvedValue({
      placeholder: 'newName',
      range: { start: { line: 0, character: 6 }, end: { line: 0, character: 13 } },
    });

    if (mode === 'failure') request.mockRejectedValue(new Error('Index unavailable'));

    const view = {
      state: EditorState.create({ doc: 'const oldName = 1', selection: { anchor: 8 } }),
      plugin: () => ({
        client,
        view,
        uri: 'file:///repo/a.ts',
        toPosition: (character: number) => ({ line: 0, character }),
        fromPosition: ({ character }: { character: number }) => character,
      }),
    };

    try {
      expect(await prepareRename(view as unknown as EditorView)).toEqual(
        mode === 'unsupported'
          ? { problem: "This can't be renamed" }
          : mode === 'failure'
            ? { problem: 'Index unavailable' }
            : { text: mode === 'prepared' ? 'newName' : 'oldName', from: 6 },
      );
      expect(request).toHaveBeenCalledTimes(mode === 'word' || mode === 'unsupported' ? 0 : 1);
    } finally {
      request.mockRestore();
    }
  });
}

afterEach(() => {
  for (const language of Source.servers.keys()) stopLspServer(directory, language);

  Source.servers.clear();
  globalThis.EventSource = realSource;
  globalThis.fetch = realFetch;
});

const servers = (mode: 'edits' | 'unsupported' | 'failure' | 'unavailable' | 'outside') => {
  const moves: { language: string; files: { oldUri: string; newUri: string }[] }[] = [];

  globalThis.EventSource = Source as unknown as typeof EventSource;
  globalThis.fetch = (async (url: string, options: RequestInit) => {
    const language = new URL(url, 'http://fixture').pathname.split('/').at(-1) ?? '';

    const message = JSON.parse(
      JSON.parse(typeof options.body === 'string' ? options.body : '').message,
    );

    const source = Source.servers.get(language);

    const answer = (result: unknown) =>
      source?.emit('message', JSON.stringify({ jsonrpc: '2.0', id: message.id, result }));

    if (mode === 'unavailable') {
      source?.emit('unavailable', { reason: 'Not installed' });
    } else if (message.method === 'initialize') {
      answer({
        capabilities:
          mode === 'unsupported' ? {} : { workspace: { fileOperations: { willRename: {} } } },
      });
    } else if (message.method === 'workspace/willRenameFiles') {
      moves.push({ language, files: message.params.files });

      if (mode === 'failure') {
        source?.emit(
          'message',
          JSON.stringify({
            jsonrpc: '2.0',
            id: message.id,
            error: { message: 'Index unavailable' },
          }),
        );
      } else {
        answer({
          changes: {
            [mode === 'outside' ? 'file:///outside.ts' : `file://${directory}/imports.ts`]: [
              {
                range: { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } },
                newText: language,
              },
            ],
          },
        });
      }
    }

    return Response.json({ ok: true });
  }) as unknown as typeof fetch;

  return moves;
};

test('file moves ask TypeScript for its import edits', async () => {
  const requests = servers('edits');

  const { edits } = await fileMoveEdits(directory, [{ from: 'a.ts', to: 'b.ts' }]);

  expect(requests).toEqual([
    {
      language: 'typescript',
      files: [{ oldUri: `file://${directory}/a.ts`, newUri: `file://${directory}/b.ts` }],
    },
  ]);
  expect(edits.map(({ path }) => path)).toEqual(['imports.ts']);
});

test('a server that doesn’t follow moves has nothing to update', async () => {
  const requests = servers('unsupported');

  expect(await fileMoveEdits(directory, [{ from: 'a.ts', to: 'b.ts' }])).toEqual({
    edits: [],
    problems: [],
  });
  expect(requests).toEqual([]);
});

for (const mode of ['failure', 'unavailable', 'outside'] as const) {
  test(`${mode} import updates are reported`, async () => {
    servers(mode);

    const result = await fileMoveEdits(directory, [{ from: 'a.ts', to: 'b.ts' }]);

    expect(result.edits).toEqual([]);
    expect(result.problems).toEqual([expect.stringContaining('imports')]);
  });
}

for (const failed of ['diagnostics', 'fixes', 'sources', 'both'] as const) {
  test(`code actions keep successful results when ${failed} fail`, async () => {
    const handlers = new Set<(message: string) => void>();
    const contexts: object[] = [];
    const range = { start: { line: 0, character: 0 }, end: { line: 0, character: 3 } };
    const diagnostic = { range, message: 'Pushed problem' };
    const uri = 'file:///repo/a.rs';
    const client = new SessionClient({ rootUri: 'file:///repo' }, 'standard');

    const holder = {
      state: EditorState.create({ doc: 'bad' }),
      dom: { isConnected: true },
      dispatch: (...specs: TransactionSpec[]) => {
        holder.state = holder.state.update(...specs).state;
      },
      plugin: () => ({
        client,
        uri,
        syncedDoc: holder.state.doc,
        unsyncedChanges: ChangeSet.empty(holder.state.doc.length),
        toPosition: (character: number) => ({ line: 0, character }),
      }),
    };

    const view = holder as unknown as EditorView;

    client.connect({
      subscribe: (handler) => {
        handlers.add(handler);
      },
      unsubscribe: (handler) => {
        handlers.delete(handler);
      },
      send: (text) => {
        const { id, method, params } = JSON.parse(text);

        if (id === undefined) return;

        const kind =
          method === 'textDocument/diagnostic'
            ? 'diagnostics'
            : params?.context?.only
              ? 'sources'
              : 'fixes';

        const error = failed === kind || (failed === 'both' && kind !== 'diagnostics');

        if (method === 'textDocument/codeAction') contexts.push(params.context);

        const result =
          method === 'initialize'
            ? { capabilities: { diagnosticProvider: {}, codeActionProvider: true } }
            : kind === 'diagnostics'
              ? { items: [] }
              : [{ title: kind, edit: { changes: { [uri]: [{ range, newText: kind }] } } }];

        queueMicrotask(() => {
          for (const handler of handlers) {
            handler(
              JSON.stringify({
                jsonrpc: '2.0',
                id,
                ...(method !== 'initialize' && error
                  ? { error: { message: `${kind} unavailable` } }
                  : { result }),
              }),
            );
          }
        });
      },
    });
    await client.initializing;
    client.workspace.openFile(uri, 'rust', view);
    pushDiagnostics.notificationHandlers['textDocument/publishDiagnostics'](client, {
      uri,
      diagnostics: [diagnostic],
    });

    try {
      const result = await codeActions(view, '/repo');

      expect(Array.isArray(result) ? result.map(({ title }) => title) : result).toEqual(
        failed === 'both'
          ? 'fixes unavailable'
          : ['fixes', 'sources'].filter((kind) => kind !== failed),
      );
      expect(contexts).toEqual([
        { diagnostics: [diagnostic] },
        { diagnostics: [], only: ['source'] },
      ]);
    } finally {
      client.disconnect();
    }
  });
}
