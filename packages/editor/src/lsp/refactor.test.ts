import { afterEach, expect, spyOn, test } from 'bun:test';

import { LSPClient } from '@codemirror/lsp-client';
import { ChangeSet, EditorState } from '@codemirror/state';
import type { TransactionSpec } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';

import { FakeEventSource, fakeStreams } from '../testing/event-source.fixture';
import { pushDiagnostics } from './diagnostics';
import { answerPosts } from './lsp-backend.fixture';
import { fakeServer, Refused } from './lsp-server.fixture';
import { codeActions, fileMoveEdits, prepareRename } from './refactor';
import { SessionClient } from './session-client';
import { stopLspServer } from './sessions';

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

afterEach(() => stopLspServer(directory, 'typescript'));

fakeStreams();

type Move = { files: { oldUri: string; newUri: string }[] };

const moveFile = (mode: 'edits' | 'unsupported' | 'failure' | 'unavailable' | 'outside') => {
  const moves: Move['files'][] = [];

  answerPosts<{ method?: string; params: Move }>(({ method, params }) => {
    if (mode === 'unavailable') {
      FakeEventSource.opened[0]?.emit('unavailable', { reason: 'Not installed' });
    }

    if (method === 'initialize') {
      return {
        capabilities:
          mode === 'unsupported' ? {} : { workspace: { fileOperations: { willRename: {} } } },
      };
    }

    if (method !== 'workspace/willRenameFiles') return undefined;

    moves.push(params.files);

    if (mode === 'failure') return new Refused('Index unavailable');

    const start = { line: 0, character: 0 };

    return {
      changes: {
        [mode === 'outside' ? 'file:///outside.ts' : `file://${directory}/imports.ts`]: [
          { range: { start, end: start }, newText: 'b' },
        ],
      },
    };
  });

  const result = fileMoveEdits(directory, [{ from: 'a.ts', to: 'b.ts' }]);

  FakeEventSource.opened[0]?.emit('session', { id: 'typescript', provider: 'standard' });

  return { moves, result };
};

test('file moves ask TypeScript for its import edits', async () => {
  const { moves, result } = moveFile('edits');
  const { edits } = await result;

  expect(moves).toEqual([
    [{ oldUri: `file://${directory}/a.ts`, newUri: `file://${directory}/b.ts` }],
  ]);
  expect(edits.map(({ path }) => path)).toEqual(['imports.ts']);
  expect(FakeEventSource.opened.map(({ language }) => language)).toEqual(['typescript']);
});

test('a server that doesn’t follow moves has nothing to update', async () => {
  const { moves, result } = moveFile('unsupported');

  expect(await result).toEqual({ edits: [], problems: [] });
  expect(moves).toEqual([]);
});

for (const mode of ['failure', 'unavailable', 'outside'] as const) {
  test(`${mode} import updates are reported`, async () => {
    const { edits, problems } = await moveFile(mode).result;

    expect(edits).toEqual([]);
    expect(problems).toEqual([expect.stringContaining('imports')]);
  });
}

for (const failed of ['diagnostics', 'fixes', 'sources', 'both'] as const) {
  test(`code actions keep successful results when ${failed} fail`, async () => {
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

    const server = fakeServer<{ method?: string; params?: { context?: { only?: string[] } } }>(
      ({ method, params }) => {
        if (method === 'initialize') {
          return { capabilities: { diagnosticProvider: {}, codeActionProvider: true } };
        }

        const kind =
          method === 'textDocument/diagnostic'
            ? 'diagnostics'
            : params?.context?.only
              ? 'sources'
              : 'fixes';

        if (method === 'textDocument/codeAction' && params?.context) contexts.push(params.context);

        if (failed === kind || (failed === 'both' && kind !== 'diagnostics')) {
          return new Refused(`${kind} unavailable`);
        }

        return kind === 'diagnostics'
          ? { items: [] }
          : [{ title: kind, edit: { changes: { [uri]: [{ range, newText: kind }] } } }];
      },
    );

    client.connect(server.transport);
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
