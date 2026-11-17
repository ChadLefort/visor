import { LSPPlugin } from '@codemirror/lsp-client';
import type { EditorView } from '@codemirror/view';

import type { TextEdit } from '../file-editor/text-edits';
import { NO_SERVER } from '../tab-commands';
import { pushedDiagnostics, type ServerDiagnostic } from './diagnostics';
import { requestResult } from './session-client';
import { holdLspClient } from './sessions';
import { fileUri } from './uri';
import { fileEditsOf, type WorkspaceEdit } from './workspace-edit';

const place = (plugin: LSPPlugin) => ({
  textDocument: { uri: plugin.uri },
  position: plugin.toPosition(plugin.view.state.selection.main.head),
});

type Prepared = { placeholder?: string; range?: TextEdit['range'] };

const describeFailure = (failure: unknown, otherwise: string) =>
  failure instanceof Error && failure.message ? failure.message : otherwise;

export const prepareRename = async (view: EditorView) => {
  const plugin = LSPPlugin.get(view);

  if (!plugin) return { problem: NO_SERVER };

  plugin.client.sync();

  try {
    await plugin.client.initializing;

    const rename = plugin.client.serverCapabilities?.renameProvider;

    if (!rename) return { problem: "This can't be renamed" };

    // Some servers rename without a preparation request.
    const prepared =
      typeof rename === 'object' && rename.prepareProvider
        ? await plugin.client.request<unknown, Prepared | null>(
            'textDocument/prepareRename',
            place(plugin),
          )
        : {};

    const word = view.state.wordAt(view.state.selection.main.head);
    const from = prepared?.range ? plugin.fromPosition(prepared.range.start) : word?.from;
    const text = prepared?.placeholder ?? (word && view.state.sliceDoc(word.from, word.to));

    return prepared && text && from !== undefined
      ? { text, from }
      : { problem: "This can't be renamed" };
  } catch (failure) {
    return { problem: describeFailure(failure, "This can't be renamed") };
  }
};

export const renameEdits = async (view: EditorView, folder: string, newName: string) => {
  const plugin = LSPPlugin.get(view);

  if (!plugin) return NO_SERVER;

  plugin.client.sync();

  try {
    const edit = await plugin.client.request<unknown, WorkspaceEdit | null>('textDocument/rename', {
      ...place(plugin),
      newName,
    });

    const files = fileEditsOf(folder, edit);

    if (!files) return "That would change a file outside this project, so nothing's changed";

    return files.length ? files : "This can't be renamed";
  } catch (failure) {
    return describeFailure(failure, "This can't be renamed");
  }
};

type CodeAction = { title: string; edit?: WorkspaceEdit };

export const codeActions = async (view: EditorView, folder: string) => {
  const plugin = LSPPlugin.get(view);

  if (!plugin) return NO_SERVER;

  const { from, to } = view.state.selection.main;
  const range = { start: plugin.toPosition(from), end: plugin.toPosition(to) };
  const textDocument = { uri: plugin.uri };

  plugin.client.sync();

  const pulled = await requestResult<unknown, { items?: ServerDiagnostic[] }>(
    plugin.client,
    'textDocument/diagnostic',
    { textDocument },
  );

  // Rust reports diagnostics both on request and independently through cargo.
  const diagnostics = [
    ...(pulled.ok ? (pulled.value.items ?? []) : []),
    ...pushedDiagnostics(plugin.client, plugin.uri),
  ].filter(
    (item) => item.range.start.line <= range.end.line && item.range.end.line >= range.start.line,
  );

  const ask = (context: object) =>
    requestResult<unknown, CodeAction[] | null>(plugin.client, 'textDocument/codeAction', {
      textDocument,
      range,
      context,
    });

  // Fixes only come for errors the request names, and source actions only when they're asked for.
  const results = await Promise.all([
    ask({ diagnostics }),
    ask({ diagnostics: [], only: ['source'] }),
  ]);

  const actions = results
    .flatMap((result) => (result.ok ? (result.value ?? []) : []))
    .flatMap(({ title, edit }) => {
      const edits = fileEditsOf(folder, edit);

      return edits?.length ? [{ title, edits }] : [];
    });

  const failed = results.find((result) => !result.ok && result.error.kind === 'other');

  if (actions.length) return actions;

  return failed && !failed.ok ? failed.error.message : 'No actions here';
};

export const organizeImportsEdits = async (view: EditorView, folder: string) => {
  const plugin = LSPPlugin.get(view);

  if (!plugin) return NO_SERVER;

  const here = plugin.toPosition(view.state.selection.main.head);

  plugin.client.sync();

  const result = await requestResult<unknown, CodeAction[] | null>(
    plugin.client,
    'textDocument/codeAction',
    {
      textDocument: { uri: plugin.uri },
      range: { start: here, end: here },
      context: { diagnostics: [], only: ['source.organizeImports'] },
    },
  );

  if (!result.ok) return result.error.message;

  const actions = result.value;

  const edits = fileEditsOf(folder, actions?.[0]?.edit);

  if (!edits) return "That would change a file outside this project, so nothing's changed";

  return edits.length ? edits : 'No imports to organize';
};

/** Import edits TypeScript's server makes for files moving, with anything that went wrong. */
export const fileMoveEdits = async (folder: string, moves: { from: string; to: string }[]) => {
  const held = holdLspClient(folder, () => {}, 'typescript');

  try {
    const result = await requestResult<unknown, WorkspaceEdit | null>(
      held.client,
      'workspace/willRenameFiles',
      {
        files: moves.map(({ from, to }) => ({
          oldUri: fileUri(folder, from),
          newUri: fileUri(folder, to),
        })),
      },
      { timeout: 10_000 },
    );

    // A server that doesn't follow moves has nothing to update.
    if (!result.ok && result.error.kind === 'unsupported') return { edits: [], problems: [] };

    if (!result.ok)
      return { edits: [], problems: [`couldn’t update imports: ${result.error.message}`] };

    const edits = fileEditsOf(folder, result.value);

    return edits
      ? { edits, problems: [] }
      : { edits: [], problems: ['couldn’t update imports outside this project'] };
  } finally {
    held.release();
  }
};
